#!/usr/bin/env python3
"""Assemble and self-test the complete rhobuilder release tarball.

The old release artifact was a bare binary; the binary's default registry and template
roots were absent. This package includes the registry, templates, plugin/UI, skills,
launcher, gates, MCP and docs, plus a wrapper that resolves the package root.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIRS = [
    "registry",
    "templates",
    "formal",
    "agents",
    "skills",
    "tools",
    "mcp",
    "gates",
    "fixtures",
    "deploy",
    "state",
    "changes",
    "docs/src",
    "docs/book",
]
FILES = [
    "README.md",
    "LICENSE",
    "THIRD_PARTY_NOTICES.md",
    "CHANGELOG.md",
    "SECURITY.md",
    "CONTRIBUTING.md",
    "CITATION.cff",
    "book.toml",
    "skills.toml",
    "Cargo.toml",
    "Cargo.lock",
    "Makefile",
    "launch-local.sh",
    "deploy-public.sh",
    "launch-rhobuilder-public.sh",
]
EXCLUDE_DIRS = {
    ".git",
    ".dsh",
    ".dsh-home",
    ".ops",
    "target",
    "node_modules",
    "__pycache__",
    ".pytest_cache",
    ".lake",
}
TEXT_SUFFIXES = {".md", ".py", ".sh", ".toml", ".json", ".yml", ".yaml", ".rs", ".js", ".mjs"}


def version() -> str:
    text = (ROOT / "Cargo.toml").read_text(encoding="utf-8")
    match = re.search(r'^version\s*=\s*"([^"]+)"', text, re.MULTILINE)
    return match.group(1) if match else "0.0.0"


def target_name() -> str:
    machine = platform.machine().lower()
    arch = "aarch64" if machine in {"aarch64", "arm64"} else "x86_64"
    return f"linux-{arch}"


def included_files() -> list[Path]:
    paths: list[Path] = []
    for name in FILES:
        path = ROOT / name
        if path.is_file():
            paths.append(path)
    for name in DIRS:
        base = ROOT / name
        if not base.is_dir():
            continue
        for path in base.rglob("*"):
            if not path.is_file():
                continue
            relative_parts = path.relative_to(ROOT).parts
            if any(part in EXCLUDE_DIRS for part in relative_parts):
                continue
            if path.suffix in {".pyc", ".tmp"}:
                continue
            paths.append(path)
    return sorted(set(paths))


def check_layout() -> list[str]:
    errors: list[str] = []
    for name in [
        "registry/primitives.json",
        "templates/dapp/common/Makefile",
        "skills.toml",
        "docs/book/index.html",
        "docs/book/manual.html",
        "docs/book/modes.html",
    ]:
        if not (ROOT / name).is_file():
            errors.append(f"missing {name}; run make docs first")
    for name in [
        "agents/deepseek/plugin/index.js",
        "agents/deepseek/ui/index.js",
        "agents/deepseek/ui/wallet-session.mjs",
        "deploy/public-hosting/src/instance-state.mjs",
        "state/registry.json",
        "tools/check_state_model.py",
        "tools/launch_dsh.py",
        "tools/devnet.py",
    ]:
        if not (ROOT / name).is_file():
            errors.append(f"missing {name}")
    wrapper = ROOT / "tools" / "launch-rhobuilder.sh"
    if not wrapper.is_file():
        errors.append("missing tools/launch-rhobuilder.sh")
    for name in [
        "launch-local.sh",
        "deploy-public.sh",
        "launch-rhobuilder-public.sh",
        "deploy/hosting/run.sh",
        "deploy/public-hosting/src/server.mjs",
        "deploy/public-hosting/src/launch-check.mjs",
        "deploy/public-hosting/src/accounts.mjs",
        "deploy/public-hosting/src/admins.mjs",
        "deploy/public-hosting/src/settings.mjs",
        "deploy/public-hosting/src/feedback.mjs",
        "deploy/public-hosting/src/runtime-env.mjs",
        "deploy/public-hosting/src/sessions.mjs",
        "deploy/public-hosting/admin.mjs",
        "deploy/public-hosting/migrate.mjs",
                                "deploy/public-hosting/instancectl.py",
        "deploy/public-hosting/install.sh",
        "deploy/public-hosting/public.json.example",
        "deploy/public-hosting/nginx.conf.example",
        "deploy/public-hosting/sudoers.example",
        "deploy/public-hosting/systemd/rhobuilder-public.service",
        "deploy/public-hosting/systemd/rhobuilder-public-instance@.service",
    ]:
        if not (ROOT / name).is_file():
            errors.append(f"missing {name}")
    for name in [
        "launch-local.sh",
        "deploy-public.sh",
        "launch-rhobuilder-public.sh",
        "deploy/public-hosting/run-control-plane.sh",
        "deploy/public-hosting/install.sh",
        "deploy/public-hosting/instancectl.py",
        "deploy/public-hosting/admin.mjs",
        "deploy/public-hosting/migrate.mjs",
                                "deploy/hosting/run.sh",
    ]:
        path = ROOT / name
        if path.is_file() and (path.stat().st_mode & 0o111) == 0:
            errors.append(f"{name} is not executable")
    for path in included_files():
        if path.suffix not in TEXT_SUFFIXES:
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        machine_path = "/home/" "patrick"
        if machine_path in text:
            errors.append(f"machine-local path in {path.relative_to(ROOT)}")
    return errors


def build(binary: Path, out: Path) -> Path:
    if not binary.is_file():
        raise SystemExit(f"package-release: binary not found: {binary}; run cargo build --release")
    out.mkdir(parents=True, exist_ok=True)
    name = f"rhobuilder-{version()}-{target_name()}"
    tar_path = out / f"{name}.tar.gz"
    staging = Path(tempfile.mkdtemp(prefix="rhobuilder-package-"))
    try:
        package = staging / name
        package.mkdir()
        for path in included_files():
            relative = path.relative_to(ROOT)
            target = package / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, target)
        (package / "bin").mkdir()
        shutil.copy2(binary, package / "bin" / "rhobuilder")
        (package / "bin" / "rhobuilder").chmod(0o755)
        # The old packaged local name is an alias for the differentiated local entry point.
        # tools/launch-rhobuilder.sh remains the internal wrapper used by hosted instances.
        (package / "launch-rhobuilder.sh").write_text(
            "#!/usr/bin/env bash\n"
            "set -euo pipefail\n"
            'exec "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/launch-local.sh" "$@"\n',
            encoding="utf-8",
        )
        (package / "launch-rhobuilder.sh").chmod(0o755)
        public_launcher = package / "launch-rhobuilder-public.sh"
        if public_launcher.is_file():
            public_launcher.chmod(0o755)
        with tarfile.open(tar_path, "w:gz") as archive:
            archive.add(package, arcname=name)
        digest = hashlib.sha256(tar_path.read_bytes()).hexdigest()
        tar_path.with_suffix(tar_path.suffix + ".sha256").write_text(
            f"{digest}  {tar_path.name}\n", encoding="utf-8"
        )
        return tar_path
    finally:
        shutil.rmtree(staging, ignore_errors=True)


def run(argv: list[str], cwd: Path, timeout: int = 120) -> subprocess.CompletedProcess[str]:
    return subprocess.run(argv, cwd=cwd, text=True, capture_output=True, check=False, timeout=timeout)


def self_test(tar_path: Path) -> list[str]:
    errors: list[str] = []
    with tempfile.TemporaryDirectory(prefix="rhobuilder-selftest-") as temporary:
        temp = Path(temporary)
        with tarfile.open(tar_path, "r:gz") as archive:
            archive.extractall(temp)
        roots = [path for path in temp.iterdir() if path.is_dir()]
        if len(roots) != 1:
            return ["tarball must contain one top-level directory"]
        root = roots[0]
        for name in ["docs/book/index.html", "docs/book/manual.html", "docs/book/modes.html"]:
            if not (root / name).is_file():
                errors.append(f"tarball is missing {name}")
        binary = root / "bin" / "rhobuilder"
        commands = [
            ([str(binary), "--json", "version"], "version"),
            ([str(binary), "--json", "registry", "list"], "registry list"),
            (
                [
                    str(binary),
                    "--json",
                    "design",
                    "check",
                    "--path",
                    "fixtures/designs/booking.json",
                ],
                "design check",
            ),
            (
                [
                    str(binary),
                    "new",
                    str(temp / "scaffold"),
                    "--design",
                    "fixtures/designs/booking.json",
                    "--template",
                    "headless",
                    "--plan",
                    "--force",
                ],
                "new plan",
            ),
            (
                [
                    str(binary),
                    "new",
                    str(temp / "scaffold-app"),
                    "--design",
                    "fixtures/designs/booking.json",
                    "--template",
                    "headless",
                    "--apply",
                    "--force",
                ],
                "new apply",
            ),
            (
                [
                    str(binary),
                    "--json",
                    "project",
                    "status",
                    "--project",
                    str(temp / "scaffold-app"),
                ],
                "project status",
            ),
        ]
        for argv, label in commands:
            try:
                proc = run(argv, root)
            except (OSError, subprocess.TimeoutExpired) as exc:
                errors.append(f"{label}: {exc}")
                continue
            if proc.returncode != 0:
                errors.append(f"{label}: exit {proc.returncode}: {(proc.stderr or proc.stdout)[-300:]}")
        try:
            proc = run(
                [sys.executable, "tools/launch_dsh.py", "--check", "--json"],
                root,
                timeout=120,
            )
            document = json.loads(proc.stdout) if proc.stdout.strip().startswith("{") else {}
            if document.get("schema") != "rhobuilder.dsh-check/v1":
                errors.append("launcher readiness: no dsh-check JSON")
        except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError) as exc:
            errors.append(f"launcher readiness: {exc}")
        try:
            proc = run([str(root / "launch-rhobuilder.sh"), "--print-config", "web"], root)
            if proc.returncode != 0 or "rhobuilder-ui" not in proc.stdout:
                errors.append("packaged wrapper did not render the rhobuilder web overlay")
        except (OSError, subprocess.TimeoutExpired) as exc:
            errors.append(f"packaged wrapper: {exc}")
        try:
            proc = run([sys.executable, "tools/devnet.py", "onboard", "--json"], root)
            document = json.loads(proc.stdout) if proc.stdout.strip().startswith("{") else {}
            if document.get("schema") != "rhobuilder.devnet-onboard/v1":
                errors.append("devnet onboard: no onboarding JSON")
            if any("testnet" in command for command in document.get("commands", [])):
                errors.append("devnet onboard: offered a testnet command")
        except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError) as exc:
            errors.append(f"devnet onboard: {exc}")
        if shutil.which("node") is None:
            errors.append("public hosting self-test needs node 24+ on PATH")
        else:
            try:
                proc = run(
                    [str(root / "deploy-public.sh"), "--help"],
                    root,
                    timeout=30,
                )
                if proc.returncode != 0 or "Usage:" not in proc.stdout:
                    errors.append("packaged public deployment entry point did not print usage")
            except (OSError, subprocess.TimeoutExpired) as exc:
                errors.append(f"packaged public deployment entry point help: {exc}")
            secrets = temp / "public-secrets"
            secrets.mkdir()
            session_secret = secrets / "session"
            client_secret = secrets / "client"
            session_secret.write_text("s" * 48, encoding="utf-8")
            client_secret.write_text("c" * 32, encoding="utf-8")
            session_secret.chmod(0o600)
            client_secret.chmod(0o600)
            config = temp / "public.json"
            config.write_text(
                json.dumps(
                    {
                        "publicUrl": "https://studio.example.com",
                        "listen": "127.0.0.1:3090",
                        "stateDir": str(temp / "public-state"),
                        "accountsFile": str(temp / "public-state" / "accounts.sqlite3"),
                        "sessionSecretFile": str(session_secret),
                        "oauth": {
                            "github": {
                                "clientId": "packaged-test",
                                "clientSecretFile": str(client_secret),
                            }
                        },
                        "instance": {"helper": ["/bin/true"]},
                    }
                ),
                encoding="utf-8",
            )
            try:
                proc = run(
                    [
                        str(root / "deploy/public-hosting/run-control-plane.sh"),
                        "--check",
                        "--config",
                        str(config),
                    ],
                    root,
                    timeout=60,
                )
                document = (
                    json.loads(proc.stdout) if proc.stdout.strip().startswith("{") else {}
                )
                if proc.returncode != 0 or document.get("ok") is not True:
                    errors.append(
                        "packaged public deployment entry point --check failed: "
                        + (proc.stderr or proc.stdout)[-300:]
                    )
            except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError) as exc:
                errors.append(f"packaged public deployment entry point --check: {exc}")
            tests = sorted(
                str(path.relative_to(root))
                for path in (root / "deploy/public-hosting/test").glob("*.test.mjs")
            )
            if not tests:
                errors.append("packaged public-hosting tests are missing")
            else:
                try:
                    proc = run(["node", "--test", *tests], root, timeout=180)
                    if proc.returncode != 0:
                        errors.append(
                            "packaged public-hosting tests failed: "
                            + (proc.stderr or proc.stdout)[-500:]
                        )
                except (OSError, subprocess.TimeoutExpired) as exc:
                    errors.append(f"packaged public-hosting tests: {exc}")
        return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="verify the source layout")
    parser.add_argument("--build", action="store_true", help="build the release tarball")
    parser.add_argument("--self-test", action="store_true", help="extract and smoke-test a tarball")
    parser.add_argument("--binary", type=Path, default=ROOT / "target" / "release" / "rhobuilder")
    parser.add_argument("--out", type=Path, default=ROOT / "dist")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    if not (args.check or args.build or args.self_test):
        parser.error("pass --check, --build or --self-test")
    report: dict[str, object] = {"schema": "rhobuilder.package/v1", "ok": True}
    errors: list[str] = []
    tar_path: Path | None = None
    if args.check:
        errors.extend(check_layout())
    if args.build or args.self_test:
        try:
            tar_path = build(args.binary, args.out)
            report["tarball"] = str(tar_path)
            report["sha256"] = hashlib.sha256(tar_path.read_bytes()).hexdigest()
        except SystemExit as exc:
            errors.append(str(exc))
    if args.self_test and tar_path is not None:
        errors.extend(self_test(tar_path))
    report["errors"] = errors
    report["ok"] = not errors
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(f"package-release: {'ok' if report['ok'] else 'failed'}")
        if tar_path:
            print(f"  tarball: {tar_path}")
        for error in errors:
            print(f"  fail: {error}")
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
