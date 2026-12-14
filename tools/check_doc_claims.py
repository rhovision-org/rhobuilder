#!/usr/bin/env python3
"""Check documentation claims against probes of the tree.

`docs/claims.toml` declares page spans with `{probe}` holes. The declaration holds no
measured value; a failing statement cannot be silenced by editing the declaration to
carry a number. A probe that measures zero fails, so a claim that did not run is not a
pass.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CLAIMS = ROOT / "docs" / "claims.toml"
HOLE = re.compile(r"\{([^}]*)\}")
INLINE_PATH = re.compile(
    r"`((?:access|crates|docs|gates|templates|registry|fixtures|tools|agents|mcp|formal|skills)/[^`\s]+)`"
)
LINE_SUFFIX = re.compile(r":\d+(?:-\d+)?$")
# Paths that exist only inside a scaffolded project, not in this tree.
GENERATED_PATHS = {
    "tools/check_demo.py",
    "tools/check_obligations.py",
    "tests/check_vendored.py",
    "tools/check_vendored.py",
}
# MCP protocol method names, not filesystem paths.
TOOL_API_NAMES = {"tools/call", "tools/list"}
# Build output: present after `make docs`, absent in a clean checkout.
GENERATED_TREES = ("docs/book",)


def count_crates(root: Path) -> int:
    return sum(
        1 for path in (root / "crates").glob("*/Cargo.toml") if path.is_file()
    )


def count_gate_files(root: Path) -> int:
    return sum(
        1
        for path in (root / "gates").iterdir()
        if path.is_file() and path.suffix in (".py", ".sh")
    )


def count_tool_names(path: Path) -> int:
    if not path.is_file():
        return 0
    names = re.findall(r"name:\s*'rhobuilder_[a-z0-9_]+'", path.read_text(encoding="utf-8"))
    return len(set(names))


def count_fixtures(root: Path) -> int:
    return len(list((root / "fixtures" / "designs").glob("*.json")))


def count_p5_suites(root: Path) -> int:
    path = root / "docs" / "src" / "evidence" / "p5-devnet.json"
    if not path.is_file():
        return 0
    document = json.loads(path.read_text(encoding="utf-8"))
    suites = document.get("suites", [])
    if isinstance(suites, dict):
        results = suites.get("results", [])
        return len(results) if isinstance(results, list) else 0
    return len(suites) if isinstance(suites, list) else 0


def count_access(root: Path, key: str) -> int:
    path = root / "access" / "intent.json"
    if not path.is_file():
        return 0
    document = json.loads(path.read_text(encoding="utf-8"))
    if key == "tests":
        claims: list[dict] = []
        for name in ("transitions", "invariants", "network_claims", "agent_rules"):
            claims.extend(document.get(name, []))
        return len(
            {
                (claim.get("test", {}).get("file"), claim.get("test", {}).get("name"))
                for claim in claims
            }
        )
    return len(document.get(key, []))


def count_public_hosting_tests(root: Path) -> int:
    total = 0
    for path in sorted((root / "deploy" / "public-hosting" / "test").glob("*.test.mjs")):
        total += len(re.findall(r'\btest\(["\']', path.read_text(encoding="utf-8")))
    for name in ("test_instancectl.py", "test_public_host_package.py"):
        path = root / "tools" / "tests" / name
        if path.is_file():
            total += len(re.findall(r'^\s*def test_', path.read_text(encoding="utf-8"), re.MULTILINE))
    return total


PROBES = {
    "crates.workspace": count_crates,
    "gates.files": count_gate_files,
    "plugin.tools": lambda root: count_tool_names(root / "agents/deepseek/plugin/index.js"),
    "mcp.tools": lambda root: count_tool_names(root / "mcp/server.mjs"),
    "fixtures.designs": count_fixtures,
    "evidence.p5_devnet.suites": count_p5_suites,
    "access.transitions": lambda root: count_access(root, "transitions"),
    "access.invariants": lambda root: count_access(root, "invariants"),
    "access.actions": lambda root: count_access(root, "actions"),
    "access.tests": lambda root: count_access(root, "tests"),
    "public_hosting.tests": count_public_hosting_tests,
}


def probe(name: str, root: Path = ROOT) -> int:
    if name not in PROBES:
        raise KeyError(name)
    return PROBES[name](root)


def load_claims(root: Path = ROOT) -> list[dict]:
    path = root / "docs" / "claims.toml"
    return tomllib.loads(path.read_text(encoding="utf-8")).get("claim", [])


def clean_path(token: str) -> str:
    """Drop a trailing line anchor, fragment or sentence punctuation from a path."""
    clean = token.rstrip(".,;:")
    clean = LINE_SUFFIX.sub("", clean)
    clean = clean.split("#", 1)[0]
    return clean.rstrip(".,;:")


def lint_paths(root: Path = ROOT) -> list[str]:
    """Fail every backtick path that does not exist, on every docs page and README.

    Claim pages alone are not enough: a stale path on a non-claim page is still a broken
    instruction. Placeholders and generated-project-only files are skipped explicitly.
    """
    errors: list[str] = []
    sources = sorted((root / "docs" / "src").rglob("*.md"))
    readme = root / "README.md"
    if readme.is_file():
        sources.append(readme)
    for source in sources:
        text = source.read_text(encoding="utf-8")
        for token in INLINE_PATH.findall(text):
            clean = clean_path(token)
            if not clean or any(marker in clean for marker in "*{<"):
                continue
            if clean in GENERATED_PATHS or clean in TOOL_API_NAMES:
                continue
            if any(clean == tree or clean.startswith(f"{tree}/") for tree in GENERATED_TREES):
                continue
            if not (root / clean).exists():
                try:
                    label = str(source.relative_to(root))
                except ValueError:
                    label = str(source)
                errors.append(f"{label}: referenced path does not exist: {clean}")
    return errors


def check(root: Path = ROOT) -> tuple[int, list[str]]:
    errors: list[str] = []
    try:
        claims = load_claims(root)
    except (OSError, tomllib.TOMLDecodeError) as exc:
        return 1, [f"cannot read {root / 'docs/claims.toml'}: {exc}"]
    if not claims:
        return 1, ["docs/claims.toml declares no claims"]
    pages: dict[str, str] = {}
    for claim in claims:
        page_name = claim.get("page", "")
        template = claim.get("template", "")
        page_path = root / page_name
        if not page_path.is_file():
            errors.append(f"{page_name}: page is missing")
            continue
        pages.setdefault(page_name, page_path.read_text(encoding="utf-8"))
        holes = HOLE.findall(template)
        if not holes:
            errors.append(f"{page_name}: template has no probe hole")
            continue
        rendered = template
        for hole in holes:
            if hole not in PROBES:
                errors.append(
                    f"{page_name}: hole {{{hole}}} is not a probe; the declaration must not carry a value"
                )
                continue
            value = probe(hole, root)
            if value == 0:
                errors.append(f"{page_name}: probe {hole} measured 0; a check that did not run is not a pass")
            rendered = rendered.replace(f"{{{hole}}}", str(value))
        if rendered not in pages[page_name]:
            errors.append(f"{page_name}: claim is not present: {rendered}")
    errors.extend(lint_paths(root))
    return (1 if errors else 0), errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="check the declared claims")
    parser.add_argument("--probe", help="print one probe's measurement")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    if args.probe:
        try:
            value = probe(args.probe)
        except KeyError:
            print(f"check-doc-claims: unknown probe {args.probe}", file=sys.stderr)
            return 2
        if args.json:
            print(json.dumps({"probe": args.probe, "value": value}))
        else:
            print(value)
        return 0
    code, errors = check()
    if args.json:
        print(
            json.dumps(
                {
                    "schema": "rhobuilder.doc-claims-check/v1",
                    "ok": code == 0,
                    "errors": errors,
                },
                indent=2,
            )
        )
    elif code == 0:
        print(f"doc-claims: ok ({len(load_claims())} claim(s))")
    else:
        print("doc-claims: failed")
        for error in errors:
            print(f"  fail: {error}")
    return code


if __name__ == "__main__":
    sys.exit(main())
