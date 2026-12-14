#!/usr/bin/env python3
"""Run and audit the vendored RhoApp `#print axioms` surface.

`lake build` compiles Audit.lean but does not inspect its output. This checker runs the
audit file, requires every declared `#print axioms` theorem to be printed, and rejects
`sorryAx` or any axiom outside the allowed set. Exit 2 when lake is unavailable.
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RHOAPP = Path("formal/lean/RhoApp")
AUDIT = Path("RhoApp/Audit.lean")
ALLOWED = {"propext", "Classical.choice", "Quot.sound"}
THEOREM = re.compile(r"^#print axioms\s+([A-Za-z0-9_.]+)\s*$", re.M)
DEPENDS = re.compile(r"'([^']+)' depends on axioms: \[(.*)\]")
NO_AXIOMS = re.compile(r"'([^']+)' does not depend on any axioms")


def expected_theorems(audit_text: str) -> list[str]:
    return THEOREM.findall(audit_text)


def parse_axioms(text: str) -> dict[str, set[str]]:
    parsed: dict[str, set[str]] = {}
    for line in text.splitlines():
        match = DEPENDS.search(line)
        if match:
            parsed[match.group(1)] = {
                item.strip() for item in match.group(2).split(",") if item.strip()
            }
            continue
        match = NO_AXIOMS.search(line)
        if match:
            parsed[match.group(1)] = set()
    return parsed


def audit(output: str, expected: list[str]) -> list[str]:
    errors: list[str] = []
    parsed = parse_axioms(output)
    if not parsed:
        return ["no `#print axioms` output; the audit did not run"]
    for theorem, axioms in sorted(parsed.items()):
        if "sorryAx" in axioms:
            errors.append(f"{theorem}: depends on sorryAx")
        extra = axioms - ALLOWED
        if extra:
            errors.append(f"{theorem}: unexpected axioms {', '.join(sorted(extra))}")
    printed_names = set(parsed)
    for theorem in expected:
        if not any(name == theorem or name.rsplit(".", 1)[-1] == theorem.rsplit(".", 1)[-1] for name in printed_names):
            errors.append(f"{theorem}: declared in Audit.lean but not printed")
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", default=str(ROOT), help="repository root")
    parser.add_argument("--axioms", help="validate captured output instead of running lake")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    project = root / RHOAPP
    audit_path = project / AUDIT
    if not audit_path.is_file():
        print(f"rhoapp-axioms: missing {audit_path}")
        return 1
    expected = expected_theorems(audit_path.read_text(encoding="utf-8"))
    if not expected:
        print("rhoapp-axioms: Audit.lean declares no #print axioms lines")
        return 1
    if args.axioms:
        text = Path(args.axioms).read_text(encoding="utf-8")
    else:
        if subprocess.run(
            ["sh", "-c", "command -v lake"], capture_output=True, check=False
        ).returncode != 0:
            print("rhoapp-axioms: not_run (lake is not installed)")
            return 2
        proc = subprocess.run(
            ["lake", "env", "lean", str(AUDIT)],
            cwd=project,
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            print("rhoapp-axioms: failed")
            for line in (proc.stdout + proc.stderr).splitlines()[-20:]:
                print(f"  {line}")
            return 1
        text = proc.stdout + proc.stderr
    errors = audit(text, expected)
    print(
        f"rhoapp-axioms: {'ok' if not errors else 'failed'} "
        f"({len(parse_axioms(text))} printed, {len(expected)} declared)"
    )
    for error in errors:
        print(f"  fail: {error}")
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
