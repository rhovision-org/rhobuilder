#!/usr/bin/env python3
"""Check that a demo project still labels every code file as demo code.

A project is demo when `.rhobuilder.json` has `"demo": true`. The scaffold writes the
banner; this gate catches later files that were added without it. Remove the marker only
after the project has passed SysDev/End-to-end verification.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

BANNER = "DEMO CODE"
SUFFIXES = {
    ".rho",
    ".rs",
    ".ts",
    ".tsx",
    ".js",
    ".jsx",
    ".mjs",
    ".lean",
    ".py",
    ".sh",
    ".yml",
    ".yaml",
    ".toml",
    ".md",
    ".html",
    ".css",
}
SKIP_DIRS = {
    ".git",
    ".lake",
    ".ops",
    "target",
    "node_modules",
    "docs/book",
    "__pycache__",
}
SKIP_FILES = {"Cargo.lock", "package-lock.json", "LICENSE"}


def demo_project(project: Path) -> bool:
    try:
        value = json.loads((project / ".rhobuilder.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False
    return value.get("demo") is True


def skip(path: Path, project: Path) -> bool:
    relative = path.relative_to(project)
    if path.name in SKIP_FILES or path.name.startswith("."):
        return True
    parts = relative.parts
    for index in range(len(parts)):
        if "/".join(parts[: index + 1]) in SKIP_DIRS or parts[index] in SKIP_DIRS:
            return True
    return False


def unlabelled(project: Path) -> list[str]:
    missing: list[str] = []
    for path in sorted(project.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in SUFFIXES or skip(path, project):
            continue
        try:
            lines = path.read_text(encoding="utf-8").splitlines()[:5]
        except (OSError, UnicodeDecodeError):
            continue
        if not any(BANNER in line for line in lines):
            missing.append(str(path.relative_to(project)))
    return missing


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--project", type=Path, default=Path("."))
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    project = args.project.resolve()
    if not demo_project(project):
        payload = {"schema": "rhobuilder.demo-check/v1", "ok": True, "demo": False, "missing": []}
        print(json.dumps(payload, indent=2) if args.json else "demo-check: ok (not a demo project)")
        return 0
    missing = unlabelled(project)
    if missing:
        payload = {
            "schema": "rhobuilder.demo-check/v1",
            "ok": False,
            "demo": True,
            "missing": missing[:10],
            "count": len(missing),
            "hint": (
                "This project is marked demo. Add the DEMO CODE banner to every code file, "
                'or remove "demo": true only after SysDev/End-to-end verification.'
            ),
        }
        if args.json:
            print(json.dumps(payload, indent=2))
        else:
            print(f"demo-check: {len(missing)} code file(s) without the DEMO CODE banner")
            for name in missing[:10]:
                print(f"  {name}")
            print(payload["hint"])
        return 1
    payload = {"schema": "rhobuilder.demo-check/v1", "ok": True, "demo": True, "missing": []}
    print(json.dumps(payload, indent=2) if args.json else "demo-check: ok (all code files labelled)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
