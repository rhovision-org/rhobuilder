#!/usr/bin/env python3
"""Check the state-model registry against its document, owners and tagged tests.

The checker proves linkage, not behaviour: tests supply the behavioural evidence. It fails
when a clause, owner symbol, tagged test or document clause exists on only one side, or when
an implemented clause has no test bound to it.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REGISTRY = ROOT / "state" / "registry.json"
DOCS = [
    ROOT / "docs" / "src" / "state-model.md",
    ROOT / "docs" / "src" / "auth-process-model.md",
]
ID_RE = re.compile(r"SM-[A-Z]+-\d{3}")
TAG_RE = re.compile(r"@state:(SM-[A-Z]+-\d{3})")
JS_TEST_RE = re.compile(
    r"(?P<tags>(?:^[ \t]*//[ \t]*@state:SM-[A-Z]+-\d{3}[ \t]*\n)+)"
    r"[ \t]*test\(\s*(?P<quote>[\"'])(?P<name>(?:\\.|(?!\1).)+)(?P=quote)",
    re.MULTILINE,
)
PY_TEST_RE = re.compile(
    r"(?P<tags>(?:^[ \t]*#[ \t]*@state:SM-[A-Z]+-\d{3}[ \t]*\n)+)"
    r"[ \t]*def[ \t]+(?P<name>test_[A-Za-z0-9_]+)\(",
    re.MULTILINE,
)


def load_registry() -> dict:
    return json.loads(REGISTRY.read_text(encoding="utf-8"))


def read_file(path: str) -> str:
    return (ROOT / path).read_text(encoding="utf-8")


def tagged_tests(paths: list[Path]) -> dict[tuple[str, str], set[str]]:
    found: dict[tuple[str, str], set[str]] = {}
    files: set[Path] = set()
    for path in paths:
        if path.is_dir():
            files.update(path.glob("*.test.mjs"))
            files.update(path.glob("test_*.py"))
        elif path.is_file():
            files.add(path)
    for path in sorted(files):
        text = path.read_text(encoding="utf-8")
        patterns = [JS_TEST_RE] if path.suffix in {".js", ".mjs"} else [PY_TEST_RE]
        for pattern in patterns:
            for match in pattern.finditer(text):
                ids = set(TAG_RE.findall(match.group("tags")))
                name = match.group("name")
                try:
                    name = json.loads(f'"{name}"')
                except json.JSONDecodeError:
                    pass
                found.setdefault((path.relative_to(ROOT).as_posix(), name), set()).update(ids)
    return found


def source_tags(files: set[str]) -> dict[str, set[str]]:
    tags: dict[str, set[str]] = {}
    for relative in sorted(files):
        text = read_file(relative)
        for match in re.finditer(r"@state:(SM-[A-Z]+-\d{3})", text):
            tags.setdefault(match.group(1), set()).add(relative)
    return tags


def check() -> tuple[list[str], dict]:
    errors: list[str] = []
    registry = load_registry()
    if registry.get("schema") != "rhobuilder.state-model/v1":
        errors.append("registry schema must be rhobuilder.state-model/v1")
    clauses = registry.get("clauses") or []
    by_id: dict[str, dict] = {}
    for clause in clauses:
        cid = clause.get("id", "")
        if not ID_RE.fullmatch(cid):
            errors.append(f"bad clause id {cid!r}")
            continue
        if cid in by_id:
            errors.append(f"duplicate clause {cid}")
        by_id[cid] = clause
        if clause.get("kind") not in {"transition", "invariant"}:
            errors.append(f"{cid}: kind must be transition or invariant")
        if clause.get("status") not in {"proposed", "implemented"}:
            errors.append(f"{cid}: unknown status {clause.get('status')!r}")

    doc_text = ""
    for doc_path in DOCS:
        if not doc_path.is_file():
            errors.append(f"missing {doc_path.relative_to(ROOT)}")
            continue
        doc_text += "\n" + doc_path.read_text(encoding="utf-8")
    if not doc_text:
        errors.append("missing state model documents")
    doc_ids = set(ID_RE.findall(doc_text))
    for cid in sorted(doc_ids - set(by_id)):
        errors.append(f"document mentions unregistered clause {cid}")
    for cid in sorted(set(by_id) - doc_ids):
        errors.append(f"registered clause {cid} is absent from the state model documents")

    test_roots = [ROOT / "deploy/public-hosting/test", ROOT / "agents/deepseek/ui/test"]
    bound_pairs: set[tuple[str, str]] = set()
    for cid, clause in by_id.items():
        tests = clause.get("tests") or []
        if clause.get("status") == "implemented" and not tests:
            errors.append(f"{cid}: implemented clause has no bound test")
        if clause.get("status") == "implemented" and not clause.get("counterexample"):
            errors.append(f"{cid}: implemented clause has no counterexample")
        for test in tests:
            pair = (test.get("file", ""), test.get("name", ""))
            bound_pairs.add(pair)
            if not (ROOT / pair[0]).is_file():
                errors.append(f"{cid}: missing test file {pair[0]}")
    found = tagged_tests(test_roots)
    for pair, ids in sorted(found.items()):
        for cid in sorted(ids):
            if cid not in by_id:
                errors.append(f"{pair[0]}: tagged with unknown clause {cid}")
                continue
            bound_for_clause = {
                (t.get("file"), t.get("name")) for t in by_id[cid].get("tests", [])
            }
            if pair not in bound_for_clause:
                errors.append(f"{pair[0]}::{pair[1]} tagged {cid} but not bound in registry")
    for pair in sorted(bound_pairs):
        ids = found.get(pair)
        if not ids:
            errors.append(f"bound test {pair[0]}::{pair[1]} has no @state tag")
    for cid, clause in by_id.items():
        for test in clause.get("tests") or []:
            pair = (test.get("file", ""), test.get("name", ""))
            if cid not in found.get(pair, set()):
                errors.append(
                    f"{cid}: bound test {pair[0]}::{pair[1]} does not carry the clause tag"
                )

    owner_files: set[str] = set()
    for cid, clause in by_id.items():
        for owner in clause.get("owners") or []:
            relative = owner.get("file", "")
            symbol = owner.get("symbol", "")
            owner_files.add(relative)
            if not (ROOT / relative).is_file():
                errors.append(f"{cid}: owner file missing {relative}")
                continue
            if not symbol or symbol not in read_file(relative):
                errors.append(f"{cid}: symbol {symbol!r} not found in {relative}")

    declared = source_tags(owner_files)
    for cid in sorted(set(declared) - set(by_id)):
        errors.append(f"source tagged with unknown clause {cid}: {sorted(declared[cid])}")
    for cid in sorted(set(by_id) - set(declared)):
        errors.append(f"{cid}: no @state source annotation in an owner file")

    cells = registry.get("cells") or []
    if not cells:
        errors.append("registry declares no mutable state cells")
    for cell in cells:
        for key in ("name", "file", "symbol", "owner", "lifetime", "reset"):
            if not cell.get(key):
                errors.append(f"cell {cell.get('name', '?')}: missing {key}")
        relative = cell.get("file", "")
        if not (ROOT / relative).is_file():
            errors.append(f"cell {cell.get('name', '?')}: file missing {relative}")
        elif cell.get("symbol") and cell["symbol"] not in read_file(relative):
            errors.append(f"cell {cell.get('name', '?')}: symbol missing in {relative}")

    summary = {
        "schema": registry.get("schema"),
        "clauses": len(by_id),
        "implemented": sum(1 for c in by_id.values() if c.get("status") == "implemented"),
        "tests": len(bound_pairs),
        "cells": len(cells),
        "errors": len(errors),
    }
    return errors, summary


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    errors, summary = check()
    if args.json:
        print(json.dumps({**summary, "messages": errors}, indent=2))
    else:
        for error in errors:
            print(f"state-model: {error}", file=sys.stderr)
        print(
            f"state-model: {summary['implemented']}/{summary['clauses']} implemented, "
            f"{summary['tests']} bound tests, {summary['cells']} declared cells"
        )
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
