#!/usr/bin/env python3
"""Check the repository-wide specification assurance ledgers and coverage.

Claims live in domain ledgers (`state`, `access`, `spec/interfaces.json`,
`spec/protocols.json`). Each claim has a stable id, a norm reference, code owners and
executable evidence or an owned gap. `spec/sources.json` classifies every tracked file as a
governing specification, code surface or explicit exclusion. This checker verifies those
links, the registered check catalog, and generates docs/src/spec-coverage.md.
"""

from __future__ import annotations

import argparse
import fnmatch
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCES = Path("spec/sources.json")
CHECKS = Path("spec/checks.json")
INTERFACES = Path("spec/interfaces.json")
PROTOCOLS = Path("spec/protocols.json")
SECURITY = Path("spec/security.json")
STATE = Path("state/registry.json")
ACCESS = Path("access/intent.json")
STATE_DOC = Path("docs/src/state-model.md")
ACCESS_DOC = Path("docs/src/access-model.md")
PAGE = Path("docs/src/spec-coverage.md")
MAKEFILE = Path("Makefile")
CI = Path(".github/workflows/ci.yml")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def read_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def tracked_files(root: Path) -> list[str]:
    try:
        proc = subprocess.run(
            ["git", "-C", str(root), "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
            capture_output=True,
            check=True,
        )
        names = [part.decode("utf-8") for part in proc.stdout.split(b"\0") if part]
        if names:
            return sorted(names)
    except (OSError, subprocess.CalledProcessError):
        pass
    skip = {".git", "target", "dist", "node_modules", "__pycache__", ".dsh", ".dsh-home", ".ops"}
    found: list[str] = []
    for current, dirs, files in os.walk(root):
        dirs[:] = [name for name in dirs if name not in skip]
        base = Path(current)
        for name in files:
            found.append(str((base / name).relative_to(root)).replace(os.sep, "/"))
    return sorted(found)


def matches(path: str, pattern: str) -> bool:
    return fnmatch.fnmatchcase(path, pattern)


def classify_sources(sources: dict, files: list[str]) -> tuple[dict[str, str], list[str]]:
    errors: list[str] = []
    classified: dict[str, str] = {}
    documents = sources.get("documents", [])
    surfaces = sources.get("code_surfaces", [])
    exclusions = sources.get("exclusions", [])
    for path in files:
        exclusion = next((row for row in exclusions if matches(path, row.get("pattern", ""))), None)
        if exclusion:
            if not exclusion.get("reason"):
                errors.append(f"sources: exclusion {path} has no reason")
            classified[path] = "excluded"
            continue
        document = next((row for row in documents if matches(path, row.get("pattern", ""))), None)
        if document:
            role = document.get("role")
            if role not in {"normative", "contract", "generated", "evidence", "descriptive"}:
                errors.append(f"sources: {path} has unknown document role {role!r}")
            if role in {"descriptive", "evidence"} and not document.get("reason"):
                errors.append(f"sources: {path} is {role} without a reason")
            classified[path] = f"document:{role}"
            continue
        surface = next((row for row in surfaces if matches(path, row.get("pattern", ""))), None)
        if surface:
            if not surface.get("domains"):
                errors.append(f"sources: {path} has no governing domain")
            classified[path] = f"code:{surface.get('language', 'unknown')}"
            continue
        errors.append(f"sources: {path} is not classified as a specification, code surface or exclusion")
    return classified, errors


def contains_symbol(text: str, symbol: str) -> bool:
    if not symbol:
        return True
    return symbol in text


def test_declared(text: str, name: str) -> bool:
    if name in text:
        return True
    return False


def marker_count(text: str, claim_id: str) -> int:
    return text.count(f"<!-- spec:{claim_id} -->")


def load_claims(root: Path) -> tuple[list[dict], list[str]]:
    errors: list[str] = []
    claims: list[dict] = []

    state_path = root / STATE
    state_doc = (root / STATE_DOC).read_text(encoding="utf-8") if (root / STATE_DOC).is_file() else ""
    auth_doc_path = root / "docs/src/auth-process-model.md"
    auth_doc = auth_doc_path.read_text(encoding="utf-8") if auth_doc_path.is_file() else ""
    if state_path.is_file():
        registry = read_json(state_path)
        for clause in registry.get("clauses", []):
            ident = str(clause.get("id"))
            norm_file = STATE_DOC if ident in state_doc else Path("docs/src/auth-process-model.md")
            claims.append(
                {
                    "id": clause.get("id"),
                    "domain": "state",
                    "norm": {"file": str(norm_file), "text": ident},
                    "owners": clause.get("owners", []),
                    "tests": clause.get("tests", []),
                    "checks": [],
                    "gap": None,
                    "legacy": True,
                    "source": str(STATE),
                }
            )
        if not state_doc:
            errors.append("state ledger exists without docs/src/state-model.md")

    access_path = root / ACCESS
    access_doc = (root / ACCESS_DOC).read_text(encoding="utf-8") if (root / ACCESS_DOC).is_file() else ""
    if access_path.is_file():
        intent = read_json(access_path)
        for key in ("transitions", "invariants", "network_claims", "agent_rules"):
            for item in intent.get(key, []):
                claims.append(
                    {
                        "id": item.get("id"),
                        "domain": "access",
                        "norm": {"file": str(ACCESS_DOC), "text": str(item.get("id"))},
                        "owners": [],
                        "tests": [item.get("test", {})] if item.get("test") else [],
                        "checks": [],
                        "gap": None,
                        "legacy": True,
                        "source": str(ACCESS),
                    }
                )
        if not access_doc:
            errors.append("access ledger exists without docs/src/access-model.md")

    for relative, domain in (
        (INTERFACES, "interfaces"),
        (PROTOCOLS, "protocols"),
        (SECURITY, "security"),
    ):
        path = root / relative
        if not path.is_file():
            errors.append(f"missing ledger {relative}")
            continue
        document = read_json(path)
        if document.get("schema") != "rhobuilder.spec-ledger/v1":
            errors.append(f"{relative}: bad schema")
        if document.get("domain") != domain:
            errors.append(f"{relative}: domain must be {domain}")
        for claim in document.get("claims", []):
            claim = dict(claim)
            claim["domain"] = domain
            claim["source"] = str(relative)
            claim["legacy"] = False
            claims.append(claim)
    return claims, errors


def validate_claims(root: Path, claims: list[dict], catalog: dict) -> list[str]:
    errors: list[str] = []
    seen_ids: dict[str, str] = {}
    seen_norms: dict[tuple[str, str], str] = {}
    checks = catalog.get("checks", [])
    check_ids = {row.get("id") for row in checks}
    makefile = (root / MAKEFILE).read_text(encoding="utf-8") if (root / MAKEFILE).is_file() else ""
    ci_text = (root / CI).read_text(encoding="utf-8") if (root / CI).is_file() else ""

    for row in checks:
        target = row.get("make", "")
        job = row.get("ci", "")
        if not re.search(rf"^{re.escape(target)}:", makefile, re.M):
            errors.append(f"check {row.get('id')}: make target {target!r} is not defined")
        if not re.search(rf"^  {re.escape(job)}:", ci_text, re.M):
            errors.append(f"check {row.get('id')}: CI job {job!r} is not defined")

    for claim in claims:
        claim_id = claim.get("id") or "?"
        if claim_id in seen_ids:
            errors.append(f"duplicate claim id {claim_id} (also in {seen_ids[claim_id]})")
        seen_ids[claim_id] = claim.get("source", "?")
        norm = claim.get("norm") or {}
        norm_file = norm.get("file")
        if not norm_file or not (root / norm_file).is_file():
            errors.append(f"{claim_id}: norm file is missing")
        else:
            text = (root / norm_file).read_text(encoding="utf-8")
            if claim.get("legacy"):
                ident = norm.get("text")
                if ident and ident not in text:
                    errors.append(f"{claim_id}: {ident} is not in {norm_file}")
            else:
                marker = norm.get("marker")
                if not marker:
                    errors.append(f"{claim_id}: norm marker is missing")
                elif marker_count(text, marker) != 1:
                    errors.append(f"{claim_id}: marker {marker} must occur exactly once in {norm_file}")
                norm_key = (norm_file, marker or claim_id)
                if norm_key in seen_norms:
                    errors.append(f"{claim_id}: norm is already committed by {seen_norms[norm_key]}")
                seen_norms[norm_key] = claim_id

        if not claim.get("legacy"):
            owners = claim.get("owners", [])
            if not owners:
                errors.append(f"{claim_id}: no code owner")
            for owner in owners:
                owner_file = owner.get("file")
                if not owner_file or not (root / owner_file).is_file():
                    errors.append(f"{claim_id}: owner file is missing: {owner_file}")
                    continue
                owner_text = (root / owner_file).read_text(encoding="utf-8", errors="replace")
                if not contains_symbol(owner_text, str(owner.get("symbol", ""))):
                    errors.append(
                        f"{claim_id}: symbol {owner.get('symbol')!r} is not in {owner_file}"
                    )

        tests = claim.get("tests") or []
        for test in tests:
            test_file = test.get("file")
            test_name = test.get("name")
            if not test_file or not test_name:
                errors.append(f"{claim_id}: test requires file and name")
                continue
            path = root / test_file
            if not path.is_file():
                errors.append(f"{claim_id}: test file is missing: {test_file}")
                continue
            text = path.read_text(encoding="utf-8", errors="replace")
            if not test_declared(text, test_name):
                errors.append(f"{claim_id}: test {test_name!r} is not declared in {test_file}")

        for check_id in claim.get("checks") or []:
            if check_id not in check_ids:
                errors.append(f"{claim_id}: unknown check id {check_id}")

        gap = claim.get("gap")
        if not tests and not (claim.get("checks") or []) and not gap:
            errors.append(f"{claim_id}: no test, check or owned gap")
        if gap:
            if not gap.get("reason") or not gap.get("owner") or not DATE_RE.match(str(gap.get("review", ""))):
                errors.append(f"{claim_id}: gap needs reason, owner and YYYY-MM-DD review date")
    return errors


def report(root: Path) -> tuple[str, dict]:
    sources = read_json(root / SOURCES)
    checks = read_json(root / CHECKS)
    claims, errors = load_claims(root)
    files = tracked_files(root)
    classified, source_errors = classify_sources(sources, files)
    errors.extend(source_errors)
    errors.extend(validate_claims(root, claims, checks))
    counts = {
        "files": len(files),
        "documents": sum(1 for value in classified.values() if value.startswith("document:")),
        "code": sum(1 for value in classified.values() if value.startswith("code:")),
        "excluded": sum(1 for value in classified.values() if value == "excluded"),
        "claims": len(claims),
        "bound": sum(1 for c in claims if c.get("tests") or c.get("checks")),
        "gaps": sum(1 for c in claims if c.get("gap")),
    }
    lines = [
        "# Specification coverage",
        "",
        "> Generated from `spec/sources.json`, the domain ledgers and the check catalog by",
        "> `tools/check_spec_coverage.py`. Edit the inputs, then run `make spec-render`.",
        "> Hand edits to this page fail the checker.",
        "",
        f"- Classified files: {counts['files']} ({counts['documents']} governing documents, "
        f"{counts['code']} code surfaces, {counts['excluded']} exclusions).",
        f"- Commitments: {counts['claims']} ({counts['bound']} with executable evidence, "
        f"{counts['gaps']} with an owned gap).",
        "",
        "| Claim | Domain | Norm | Owners | Evidence | Status |",
        "|---|---|---|---|---|---|",
    ]
    for claim in sorted(claims, key=lambda item: item.get("id") or ""):
        norm = claim.get("norm") or {}
        owner_names = ", ".join(
            f"`{owner.get('file')}` (`{owner.get('symbol', '')}`)"
            for owner in claim.get("owners", [])
        )
        tests = claim.get("tests") or []
        checks = claim.get("checks") or []
        if tests:
            evidence = ", ".join(f"`{test.get('name')}`" for test in tests[:2])
            if len(tests) > 2:
                evidence += f" (+{len(tests) - 2})"
        elif checks:
            evidence = ", ".join(f"`{item}`" for item in checks)
        elif claim.get("gap"):
            evidence = "owned gap"
        else:
            evidence = "—"
        status = "gap" if claim.get("gap") else "bound"
        lines.append(
            f"| `{claim.get('id')}` | {claim.get('domain')} | "
            f"`{norm.get('file', '')}` | {owner_names or '—'} | {evidence} | {status} |"
        )
    lines.append("")
    return "\n".join(lines), {**counts, "errors": len(errors)}


def check(root: Path = ROOT) -> tuple[int, list[str], dict]:
    try:
        expected, counts = report(root)
    except (OSError, json.JSONDecodeError) as exc:
        return 1, [f"spec-coverage: {exc}"], {}
    errors: list[str] = []
    page = root / PAGE
    if page.is_file():
        if page.read_text(encoding="utf-8") != expected:
            errors.append(f"{PAGE}: page is stale; run make spec-render")
    else:
        errors.append(f"{PAGE}: page is missing; run make spec-render")
    # Re-run validation to expose errors (report only returns counts).
    sources = read_json(root / SOURCES)
    checks = read_json(root / CHECKS)
    claims, load_errors = load_claims(root)
    _, source_errors = classify_sources(sources, tracked_files(root))
    errors.extend(load_errors)
    errors.extend(source_errors)
    errors.extend(validate_claims(root, claims, checks))
    return (1 if errors else 0), errors, counts


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--render", action="store_true")
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    try:
        page, counts = report(ROOT)
    except (OSError, json.JSONDecodeError) as exc:
        print(f"spec-coverage: {exc}", file=sys.stderr)
        return 2
    if args.render:
        if args.write:
            (ROOT / PAGE).write_text(page, encoding="utf-8")
        if not args.json:
            print(page)
        return 0
    code, errors, counts = check(ROOT)
    if args.json:
        print(json.dumps({"schema": "rhobuilder.spec-coverage/v1", "ok": code == 0, "counts": counts, "errors": errors}, indent=2))
    elif code == 0:
        print(
            f"spec-coverage: ok ({counts['claims']} claims, {counts['bound']} bound, "
            f"{counts['gaps']} gaps, {counts['files']} files classified)"
        )
    else:
        print("spec-coverage: fail", file=sys.stderr)
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
    return code


if __name__ == "__main__":
    sys.exit(main())
