#!/usr/bin/env python3
"""Require a management-of-change record for security-sensitive diffs.

The check inspects a git diff (base..head or the working tree) and requires at least one
added/modified file under `changes/security/` with the required fields when a sensitive
path changes. It is a process gate, not a cryptographic approval record.
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SENSITIVE = (
    re.compile(r"^agents/deepseek/ui/"),
    re.compile(r"^tools/launch_dsh\.py$"),
    re.compile(r"^deploy/"),
    re.compile(r"^crates/rhobuilder-chain/"),
    re.compile(r"^crates/rhobuilder-cli/"),
    re.compile(r"^spec/"),
    re.compile(r"^state/"),
    re.compile(r"^access/"),
    re.compile(r"^gates/"),
    re.compile(r"^\.github/workflows/"),
)
RECORD_RE = re.compile(r"^changes/security/[A-Za-z0-9._-]+\.md$")
REQUIRED_FIELDS = (
    "Change ID",
    "Risk class",
    "KS invariants",
    "Rollout flag",
    "Evidence",
    "Rollback",
    "Residual risk",
    "Owners and roles",
    "Security approval",
    "Release approval",
    "Review date",
    "Expiry",
)


def _git(root: Path, *args: str) -> list[str]:
    proc = subprocess.run(
        ["git", "-C", str(root), *args],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or f"git {' '.join(args)} failed")
    return [line for line in proc.stdout.splitlines() if line.strip()]


def changed_files(root: Path, base: str | None, head: str | None, working: bool) -> list[str]:
    if working:
        tracked = _git(root, "diff", "--name-only", "HEAD")
        untracked = _git(root, "ls-files", "--others", "--exclude-standard")
        return sorted(set(tracked + untracked))
    if not base or not head:
        raise RuntimeError("--base and --head are required unless --working-tree is used")
    return sorted(set(_git(root, "diff", "--name-only", f"{base}...{head}")))


def sensitive(files: list[str]) -> list[str]:
    return [path for path in files if any(pattern.search(path) for pattern in SENSITIVE)]


def validate_record(path: Path) -> list[str]:
    text = path.read_text(encoding="utf-8", errors="replace")
    errors: list[str] = []
    for field in REQUIRED_FIELDS:
        if not re.search(rf"(?m)^{re.escape(field)}:", text):
            errors.append(f"{path}: missing {field}")
    return errors


def check_change(files: list[str], root: Path = ROOT) -> list[str]:
    touched = sensitive(files)
    if not touched:
        return []
    records = [path for path in files if RECORD_RE.match(path)]
    if not records:
        return [
            "security-sensitive paths changed without a changes/security/*.md record: "
            + ", ".join(touched[:8])
        ]
    errors: list[str] = []
    for record in records:
        path = root / record
        if not path.is_file():
            errors.append(f"{record}: change record was removed or does not exist at head")
            continue
        errors.extend(validate_record(path))
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--base")
    parser.add_argument("--head", default="HEAD")
    parser.add_argument("--working-tree", action="store_true")
    parser.add_argument("--root", default=str(ROOT))
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    try:
        files = changed_files(root, args.base, args.head, args.working_tree)
    except RuntimeError as exc:
        print(f"security-change-check: {exc}", file=sys.stderr)
        return 2
    errors = check_change(files, root)
    if errors:
        print("security-change-check: failed", file=sys.stderr)
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
        return 1
    print(
        "security-change-check: ok "
        f"({len(sensitive(files))} sensitive path(s), "
        f"{len([p for p in files if RECORD_RE.match(p)])} record(s))"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
