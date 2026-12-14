#!/usr/bin/env python3
"""Build and check the worked bookable-service Lean example in a scaffolded layout."""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE_LEAN = Path("templates/dapp/common/spec/lean")
EXAMPLE = Path("templates/dapp/examples/bookable-service")
RHOAPP = Path("formal/lean/RhoApp")


def assemble(target: Path, root: Path = ROOT) -> None:
    template = root / TEMPLATE_LEAN
    example = root / EXAMPLE
    rhoapp = root / RHOAPP
    shutil.copytree(template, target / "spec/lean", dirs_exist_ok=True)
    shutil.copytree(rhoapp / "RhoApp", target / "spec/lean/RhoApp", dirs_exist_ok=True)
    shutil.copy2(rhoapp / "RhoApp.lean", target / "spec/lean/RhoApp.lean")
    for name in ("__App__/Dispute.lean", "__App__/Audit.lean", "__App__.lean"):
        shutil.copy2(example / "spec/lean" / name, target / "spec/lean" / name)
    target_flows = target / "spec/flows"
    target_flows.mkdir(parents=True, exist_ok=True)
    shutil.copy2(example / "spec/flows/core.yaml", target_flows / "core.yaml")


def check(root: Path = ROOT) -> tuple[list[str], str | None]:
    if shutil.which("lake") is None:
        return [], "lake is not installed"
    with tempfile.TemporaryDirectory(prefix="rhobuilder-formal-example-") as temporary:
        project = Path(temporary)
        assemble(project, root)
        build = subprocess.run(
            ["lake", "build"],
            cwd=project / "spec/lean",
            capture_output=True,
            text=True,
            check=False,
        )
        if build.returncode != 0:
            return ["lake build failed:\n" + (build.stdout + build.stderr)[-1200:]], None
        obligations = subprocess.run(
            [sys.executable, str(root / "gates/check_obligations.py"), "--project", str(project), "--strict"],
            capture_output=True,
            text=True,
            check=False,
        )
        if obligations.returncode != 0:
            return [
                "obligations failed:\n" + (obligations.stdout + obligations.stderr)[-1200:]
            ], None
        audit = subprocess.run(
            ["lake", "env", "lean", "__App__/Audit.lean"],
            cwd=project / "spec/lean",
            capture_output=True,
            text=True,
            check=False,
        )
        if audit.returncode != 0:
            return ["Lean audit failed:\n" + (audit.stdout + audit.stderr)[-1200:]], None
        captured = project / "axioms.txt"
        captured.write_text(audit.stdout + audit.stderr, encoding="utf-8")
        axioms = subprocess.run(
            [
                sys.executable,
                str(root / "gates/check_axioms.py"),
                "--project",
                str(project),
                "--axioms",
                str(captured),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if axioms.returncode != 0:
            return ["axiom audit failed:\n" + (axioms.stdout + axioms.stderr)[-1200:]], None
        return [], None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    args = parser.parse_args(argv)
    errors, not_run = check()
    if not_run:
        print(f"formal-example: not_run ({not_run})")
        return 2
    if errors:
        print("formal-example: failed")
        for error in errors:
            print(f"  {error}")
        return 1
    print("formal-example: ok (build, obligations and axiom audit)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
