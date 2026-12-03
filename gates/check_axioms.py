#!/usr/bin/env python3
"""Audit Lean's `#print axioms` output for the app's claimed theorems.

The obligation checker ties a named theorem to the model; this checker catches a theorem
that is true only because it (transitively) depends on `sorryAx`. It never calls the
result a refinement. Exit 2 when `lake` is unavailable, so `not_run` is not a pass.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

ALLOWED = {"propext", "Classical.choice", "Quot.sound"}
DEPENDS = re.compile(r"'([^']+)' depends on axioms: \[(.*)\]")
NO_AXIOMS = re.compile(r"'([^']+)' does not depend on any axioms")


def claimed_theorems(project: Path) -> list[str]:
    flows_path = project / "spec" / "flows" / "core.yaml"
    if not flows_path.is_file():
        return []
    try:
        flows = json.loads(flows_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return []
    claimed: list[str] = []
    for component in flows.get("components", []):
        if not component.get("arms"):
            continue
        status = component.get("lean_status", "missing")
        theorem = component.get("lean", "")
        if status not in ("owed", "missing") and theorem:
            claimed.append(theorem)
    return claimed


def parse_axioms(text: str) -> dict[str, set[str]]:
    parsed: dict[str, set[str]] = {}
    for line in text.splitlines():
        match = DEPENDS.search(line)
        if match:
            axioms = {
                item.strip() for item in match.group(2).split(",") if item.strip()
            }
            parsed[match.group(1)] = axioms
            continue
        match = NO_AXIOMS.search(line)
        if match:
            parsed[match.group(1)] = set()
    return parsed


def printed(parsed: dict[str, set[str]], theorem: str) -> bool:
    return any(
        key == theorem or key.rsplit(".", 1)[-1] == theorem for key in parsed
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--project", default=".", help="generated project root")
    parser.add_argument(
        "--axioms",
        help="read captured #print axioms output instead of running lake",
    )
    args = parser.parse_args(argv)
    project = Path(args.project).resolve()
    claimed = claimed_theorems(project)
    if args.axioms:
        text = Path(args.axioms).read_text(encoding="utf-8")
    else:
        lean_root = project / "spec" / "lean"
        audits = sorted(lean_root.glob("*/Audit.lean"))
        if not audits:
            print("check_axioms: not_run (no spec/lean/*/Audit.lean)")
            return 2
        if subprocess.run(
            ["sh", "-c", "command -v lake"], capture_output=True, check=False
        ).returncode != 0:
            print("check_axioms: not_run (lake is not installed)")
            return 2
        audit = audits[0]
        relative = audit.relative_to(lean_root)
        proc = subprocess.run(
            ["lake", "env", "lean", str(relative)],
            cwd=lean_root,
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            print("check_axioms: failed")
            for line in (proc.stdout + proc.stderr).splitlines()[-20:]:
                print(f"  {line}")
            return 1
        text = proc.stdout + proc.stderr
    parsed = parse_axioms(text)
    violations: list[str] = []
    if not parsed:
        violations.append("no `#print axioms` output; the audit did not run")
    for theorem, axioms in sorted(parsed.items()):
        if "sorryAx" in axioms:
            violations.append(f"{theorem}: depends on sorryAx")
        extra = axioms - ALLOWED
        if extra:
            violations.append(f"{theorem}: unexpected axioms {', '.join(sorted(extra))}")
    for theorem in claimed:
        if not printed(parsed, theorem):
            violations.append(f"{theorem}: claimed but not printed by the axiom audit")
    print(
        f"check_axioms: {'ok' if not violations else 'failed'} "
        f"({len(parsed)} theorem(s), {len(claimed)} claimed)"
    )
    for violation in violations:
        print(f"  fail: {violation}")
    return 0 if not violations else 1


if __name__ == "__main__":
    sys.exit(main())
