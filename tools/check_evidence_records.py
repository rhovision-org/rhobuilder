#!/usr/bin/env python3
"""Ensure committed evidence records are historical records, not live verification."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EVIDENCE = Path("docs/src/evidence")
DOC = Path("docs/src/evidence.md")
SOURCES = Path("spec/sources.json")
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}T")


def check(root: Path = ROOT) -> list[str]:
    errors: list[str] = []
    doc = (root / DOC).read_text(encoding="utf-8")
    if "Evidence is not authority" not in doc or "baseline verify --deep" not in doc:
        errors.append(f"{DOC}: must say evidence is not authority and name baseline verify --deep")
    sources = json.loads((root / SOURCES).read_text(encoding="utf-8"))
    if not any(
        row.get("pattern") == "docs/src/evidence/*.json" and row.get("role") == "evidence"
        for row in sources.get("documents", [])
    ):
        errors.append(f"{SOURCES}: docs/src/evidence/*.json must be classified as evidence")
    records = [
        path for path in sorted((root / EVIDENCE).glob("*.json"))
        if not path.name.endswith(".template.json")
    ]
    if not records:
        errors.append("no committed evidence records found")
    for path in records:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            errors.append(f"{path.relative_to(root)}: invalid JSON: {exc}")
            continue
        label = path.relative_to(root)
        if data.get("authority") != "historical-record":
            errors.append(f"{label}: authority must be historical-record")
        if not str(data.get("recordedAt", "")).startswith("20") or not DATE.match(
            str(data.get("recordedAt", ""))
        ):
            errors.append(f"{label}: recordedAt must be an ISO timestamp")
        schema = data.get("schema")
        if not isinstance(schema, str) or not schema.startswith("rhobuilder."):
            errors.append(f"{label}: schema is missing")
    return errors


def main() -> int:
    errors = check()
    if errors:
        print("evidence-check: failed", file=sys.stderr)
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
        return 1
    print("evidence-check: ok (records are historical and doc denies authority)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
