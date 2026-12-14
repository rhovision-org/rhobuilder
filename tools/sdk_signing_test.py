#!/usr/bin/env python3
"""Run the pinned rcash-sdk signing-domain tests.

`cargo test --workspace` does not compile dependency test targets, so a workspace-green
run is not evidence that the mock-node signing tests ran. This gate resolves `rcash-sdk`,
checks its source rev against `registry/pins.json`, lists the `signing_domain` tests and
fails when none are collected. Without `--check` it also runs them.

A missing package, a rev mismatch, zero collected tests or a failing test is a failure. It
never reports `not_run`; an absent proof is not a pass.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = "rhobuilder.sdk-signing-check/v1"
PACKAGE = "rcash-sdk"
TEST_TARGETS = ("signing_domain", "hostlist")
REQUIRED_TESTS = {
    "signing_domain": (
        "a_wrong_pinned_genesis_is_refused_before_posting",
        "a_legacy_cache_entry_is_refused_under_d1",
        "a_d1_cached_replay_rechecks_the_node_genesis",
    ),
    "hostlist": ("a_cached_retry_stays_on_its_pinned_node",),
}


def load_pin(root: Path = ROOT) -> str:
    path = root / "registry" / "pins.json"
    pins = json.loads(path.read_text(encoding="utf-8"))
    rev = (pins.get("sdk") or {}).get("r-cash", {}).get("rev")
    if not isinstance(rev, str) or len(rev) != 40:
        raise ValueError("registry/pins.json: sdk.r-cash.rev must be a 40-hex commit")
    return rev


def count_listed(output: str) -> int:
    """Count tests in `cargo test -- --list` output."""
    return sum(1 for line in output.splitlines() if line.strip().endswith(": test"))


def listed_names(output: str) -> set[str]:
    names: set[str] = set()
    for line in output.splitlines():
        text = line.strip()
        if text.endswith(": test"):
            name = text[: -len(": test")].strip()
            names.add(name.rsplit("::", 1)[-1])
    return names


def run_cargo(
    argv: list[str], root: Path, env: dict[str, str]
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        argv,
        cwd=root,
        env=env,
        capture_output=True,
        text=True,
        timeout=1800,
        check=False,
    )


def evaluate(
    root: Path = ROOT,
    check_only: bool = False,
    runner: Callable[
        [list[str], Path, dict[str, str]], subprocess.CompletedProcess[str]
    ] = run_cargo,
) -> tuple[int, dict[str, object]]:
    report: dict[str, object] = {"schema": SCHEMA, "ok": False, "status": "fail"}
    try:
        rev = load_pin(root)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        report["error"] = str(exc)
        return 1, report
    report["rev"] = rev

    env = dict(os.environ)
    env["CARGO_TARGET_DIR"] = str(root / "target" / "sdk-signing")

    metadata = runner(["cargo", "metadata", "--format-version", "1", "--locked"], root, env)
    if metadata.returncode != 0:
        report["error"] = f"cargo metadata failed: {metadata.stderr.strip()}"
        return 1, report
    try:
        packages = json.loads(metadata.stdout).get("packages", [])
    except json.JSONDecodeError as exc:
        report["error"] = f"cargo metadata did not return JSON: {exc}"
        return 1, report

    package = next((item for item in packages if item.get("name") == PACKAGE), None)
    if package is None:
        report["error"] = f"cargo metadata did not resolve {PACKAGE}"
        return 1, report
    source = str(package.get("source") or "")
    if f"rev={rev}" not in source:
        report["error"] = (
            f"{PACKAGE} resolves {source or 'without a git source'}, expected rev={rev}"
        )
        return 1, report
    manifest = package.get("manifest_path")
    if not manifest:
        report["error"] = f"{PACKAGE} has no manifest path"
        return 1, report

    total = 0
    per_target: dict[str, int] = {}
    for target in TEST_TARGETS:
        listed = runner(
            ["cargo", "test", "--manifest-path", manifest, "--test", target, "--", "--list"],
            root,
            env,
        )
        if listed.returncode != 0:
            report["error"] = f"could not list {target} tests: {listed.stderr.strip()}"
            return 1, report
        tests = count_listed(listed.stdout)
        if tests == 0:
            report["error"] = f"{target} collected zero tests"
            return 1, report
        names = listed_names(listed.stdout)
        missing = [name for name in REQUIRED_TESTS.get(target, ()) if name not in names]
        if missing:
            report["error"] = f"{target} is missing required tests: {', '.join(missing)}"
            return 1, report
        per_target[target] = tests
        total += tests
        if not check_only:
            ran = runner(
                ["cargo", "test", "--manifest-path", manifest, "--test", target],
                root,
                env,
            )
            if ran.returncode != 0:
                report["error"] = f"{target} tests failed"
                report["stdout"] = ran.stdout[-4000:]
                report["stderr"] = ran.stderr[-4000:]
                return 1, report
    report["tests"] = total
    report["targets"] = per_target
    report["ok"] = True
    report["status"] = "pass"
    return 0, report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--check",
        action="store_true",
        help="verify the rev and that tests are collected; do not run them",
    )
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--root", type=Path, default=ROOT,
                        help="workspace root (default: the repository root)")
    args = parser.parse_args(argv)

    code, report = evaluate(args.root, check_only=args.check)
    if args.json:
        print(json.dumps(report, indent=2))
    elif report["ok"]:
        print(
            f"sdk-signing: pass ({report['tests']} signing-domain tests, "
            f"rev {str(report['rev'])[:12]})"
        )
    else:
        print(f"sdk-signing: fail ({report.get('error', 'unknown error')})", file=sys.stderr)
        if report.get("stdout"):
            print(str(report["stdout"]), file=sys.stderr)
        if report.get("stderr"):
            print(str(report["stderr"]), file=sys.stderr)
    return code


if __name__ == "__main__":
    sys.exit(main())
