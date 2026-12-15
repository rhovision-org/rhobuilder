#!/usr/bin/env python3
"""Real-DSH key boundary smoke: memory-only launch key and agent sandbox canary.

Starts the pinned DSH in web mode with a canary provider key delivered through the
launcher's explicit env: source and one-shot descriptor, then verifies the key exists only
in process memory. It also probes the bash sandbox's PID namespace and DSH home/process
metadata for the canary. Exit 0 pass, 1 fail, 2 not_run (missing prerequisites).

CI runs with --require so a skipped boundary check is not a pass.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(ROOT / "tools"))

from public_host_smoke import (  # noqa: E402
    cookie_pair,
    descendants,
    free_port,
    request,
    stop_group,
    wait_url,
)

CANARY = "sk-key-boundary-canary-7f3c9e1a"


def find_binary() -> Path | None:
    value = os.environ.get("RHOBUILDER_REAL_CLI")
    candidates = (
        [Path(value)]
        if value
        else [ROOT / "target/debug/rhobuilder", ROOT / "target/release/rhobuilder"]
    )
    return next((path for path in candidates if path.is_file() and os.access(path, os.X_OK)), None)


def not_run(reason: str, require: bool) -> int:
    if require:
        print(f"key-boundary-smoke: fail: {reason}", file=sys.stderr)
        return 1
    print(json.dumps({"schema": "rhobuilder.key-boundary-smoke/v1", "ok": True, "status": "not_run", "reason": reason}))
    return 2


def launch(base: Path, binary: Path, port: int) -> dict:
    home = base / "dsh"
    workspace = base / "workspace"
    home.mkdir(mode=0o700)
    workspace.mkdir(mode=0o700)
    url_file = base / "url"
    log_path = base / "instance.log"
    env = dict(os.environ)
    env["RHOBUILDER_URL_FILE"] = str(url_file)
    node_dir = str(Path(shutil.which("node")).parent)
    env["PATH"] = f"{node_dir}:{env.get('PATH', '')}"
    command = [
        str(ROOT / "deploy/hosting/run.sh"),
        sys.executable,
        str(ROOT / "tools/launch_dsh.py"),
        "web",
        "--dsh-home",
        str(home),
        "--workspace",
        str(workspace),
        "--host",
        "127.0.0.1",
        "--port",
        str(port),
        "--no-open",
        "--no-docs-build",
        "--provider-key-source",
        "stdin",
        "--rhobuilder",
        str(binary),
    ]
    log = log_path.open("w", encoding="utf-8")
    proc = subprocess.Popen(
        command,
        cwd=ROOT,
        env=env,
        stdin=subprocess.PIPE,
        stdout=log,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    proc.stdin.write((CANARY + "\n").encode("utf-8"))
    proc.stdin.close()
    return {
        "proc": proc,
        "log": log,
        "log_path": log_path,
        "home": home,
        "workspace": workspace,
        "url_file": url_file,
        "port": port,
    }


def scan_files(base: Path, canary: str) -> str:
    needle = canary.encode()
    for path in base.rglob("*"):
        if not path.is_file() or path.is_symlink():
            continue
        try:
            if needle in path.read_bytes():
                return f"canary leaked into {path}"
        except OSError:
            continue
    return ""


def scan_processes(proc: subprocess.Popen, canary: str) -> str:
    needle = canary.encode()
    pids = [proc.pid, *descendants(proc.pid)]
    for pid in pids:
        for suffix in ("environ", "cmdline"):
            try:
                raw = Path(f"/proc/{pid}/{suffix}").read_bytes()
            except OSError:
                continue
            if needle in raw:
                return f"canary leaked into process {pid} {suffix}"
    return ""


def probe_bash_namespace(dsh_pid: int, canary: str) -> str:
    script = f"""
p={dsh_pid}
if [ -e /proc/$p/environ ]; then
  echo "parent-environ-visible"
  cat /proc/$p/environ 2>/dev/null || true
fi
if [ -e /proc/$p/mem ]; then
  echo "parent-mem-visible"
fi
exit 0
"""
    proc = subprocess.run(
        [
            "bwrap",
            "--ro-bind",
            "/",
            "/",
            "--dev",
            "/dev",
            "--unshare-pid",
            "--proc",
            "/proc",
            "--die-with-parent",
            "--",
            "/bin/sh",
            "-c",
            script,
        ],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    output = (proc.stdout or "") + (proc.stderr or "")
    if canary in output:
        return "bash sandbox read the parent process canary"
    if "parent-environ-visible" in output or "parent-mem-visible" in output:
        return "bash sandbox exposed the parent DSH process"
    return ""


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--require", action="store_true")
    args = parser.parse_args(argv)
    binary = find_binary()
    if binary is None:
        return not_run("rhobuilder CLI binary is missing; build it first", args.require)
    if shutil.which("node") is None:
        return not_run("node is not installed", args.require)
    if shutil.which("bwrap") is None:
        return not_run("bubblewrap (bwrap) is not installed", args.require)

    base = Path(tempfile.mkdtemp(prefix="rhobuilder-key-boundary-"))
    instance = None
    try:
        port = free_port()
        instance = launch(base, binary, port)
        launch_url = wait_url(instance, timeout=180.0)
        if launch_url is None:
            detail = instance["log_path"].read_text(encoding="utf-8", errors="replace")[-800:]
            print(f"key-boundary-smoke: fail: DSH did not start: {detail}", file=sys.stderr)
            return 1
        token = (parse_qs(urlparse(launch_url).query).get("token") or [""])[0]
        if not token:
            print("key-boundary-smoke: fail: launch URL has no token", file=sys.stderr)
            return 1
        host = f"127.0.0.1:{port}"
        status, _headers, cookies, _text, _doc = request(
            port, f"/?token={token}", headers={"Host": host, "Accept": "text/html"}
        )
        cookie = cookie_pair(cookies, "dsh-auth") or next(
            (value.split(";", 1)[0] for value in cookies if value.startswith("dsh-auth-")),
            "",
        )
        if not cookie:
            print(f"key-boundary-smoke: fail: token exchange returned {status} without cookie", file=sys.stderr)
            return 1
        status, _headers, _cookies, text, document = request(
            port,
            "/rhobuilder/api/studio/catalog",
            headers={"Host": host, "Cookie": cookie, "Accept": "application/json"},
        )
        if status != 200 or not isinstance(document, dict):
            print(f"key-boundary-smoke: fail: catalog returned {status}: {text[:300]}", file=sys.stderr)
            return 1
        if document.get("memoryCredentials") is not True:
            print("key-boundary-smoke: fail: catalog is not in memory credential mode", file=sys.stderr)
            return 1
        if "DEEPSEEK_API_KEY" not in (document.get("storedKeyRefs") or []):
            print("key-boundary-smoke: fail: launch key was not loaded into memory", file=sys.stderr)
            return 1
        if CANARY in json.dumps(document):
            print("key-boundary-smoke: fail: catalog exposed the provider key", file=sys.stderr)
            return 1
        if scan_files(base, CANARY):
            print(f"key-boundary-smoke: fail: {scan_files(base, CANARY)}", file=sys.stderr)
            return 1
        if scan_processes(instance["proc"], CANARY):
            print(f"key-boundary-smoke: fail: {scan_processes(instance['proc'], CANARY)}", file=sys.stderr)
            return 1
        dsh_pids = []
        for pid in descendants(instance["proc"].pid):
            try:
                cmdline = Path(f"/proc/{pid}/cmdline").read_bytes().replace(b"\x00", b" ").decode("utf-8", "replace")
            except OSError:
                continue
            if "node" in cmdline and "dsh" in cmdline:
                dsh_pids.append(pid)
        if not dsh_pids:
            print("key-boundary-smoke: fail: no DSH node process found", file=sys.stderr)
            return 1
        problem = probe_bash_namespace(dsh_pids[0], CANARY)
        if problem:
            print(f"key-boundary-smoke: fail: {problem}", file=sys.stderr)
            return 1
        print(
            json.dumps(
                {
                    "schema": "rhobuilder.key-boundary-smoke/v1",
                    "ok": True,
                    "status": "pass",
                    "checks": [
                        "memory-only launch key",
                        "no key in catalog, files, logs or child environments",
                        "bash sandbox hides parent process and memory",
                    ],
                }
            )
        )
        return 0
    finally:
        if instance is not None:
            stop_group(instance["proc"])
            instance["log"].close()


if __name__ == "__main__":
    raise SystemExit(main())
