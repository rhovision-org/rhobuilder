#!/usr/bin/env python3
"""Opt-in launch smoke: start the studio on a free port and exercise the wallet API.

This is the check that catches the class of failure `make check` missed: a host that is
newer than the rhobuilder binary the launcher selected. It starts the real studio, obtains
the launch-token cookie, and calls the read-only wallet routes against the real CLI. It
performs no live faucet request, deploy or wallet creation.
"""

from __future__ import annotations

import http.cookiejar
import json
import os
import re
import select
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KNOWN_ETH = "041e1eec23d118f0c4ffc814d4f415ac3ef3dcff"
KNOWN_REV = "11112VYAt8rUGNRRZX3eJdgagaAhtWTK8Js7F7X5iqddMVqyDTtYau"
URL_RE = re.compile(r"(http://127\.0\.0\.1:\d+/\?token=[A-Za-z0-9_-]+)")


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def start(port: int) -> tuple[subprocess.Popen[str], list[str]]:
    command = [
        sys.executable,
        str(ROOT / "tools" / "launch_dsh.py"),
        "--port",
        str(port),
        "--no-open",
        "--no-docs-build",
    ]
    proc = subprocess.Popen(
        command,
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        start_new_session=True,
    )
    lines: list[str] = []
    deadline = time.time() + 120
    assert proc.stdout is not None
    while time.time() < deadline:
        ready, _, _ = select.select([proc.stdout], [], [], 0.5)
        if not ready:
            if proc.poll() is not None:
                break
            continue
        line = proc.stdout.readline()
        if not line:
            break
        text = line.rstrip()
        lines.append(text)
        match = URL_RE.search(text)
        if match:
            return proc, lines
    return proc, lines


def stop(proc: subprocess.Popen[str]) -> None:
    if proc.poll() is not None:
        return
    try:
        os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
    except ProcessLookupError:
        return
    try:
        proc.wait(timeout=15)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
        except ProcessLookupError:
            pass
        proc.wait(timeout=10)


def api() -> tuple[urllib.request.OpenerDirector, str]:
    port = free_port()
    proc, lines = start(port)
    try:
        url = ""
        for line in lines:
            match = URL_RE.search(line)
            if match:
                url = match.group(1)
                break
        if not url:
            raise SystemExit(
                "studio-smoke: the studio did not print a launch URL\n" + "\n".join(lines[-20:])
            )
        jar = http.cookiejar.CookieJar()
        opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
        base = f"http://127.0.0.1:{port}"

        def get(path: str) -> tuple[int, str]:
            with opener.open(base + path, timeout=30) as response:
                return response.status, response.read().decode()

        def post(path: str, body: dict) -> tuple[int, str]:
            request = urllib.request.Request(
                base + path,
                data=json.dumps(body).encode(),
                headers={"content-type": "application/json"},
                method="POST",
            )
            try:
                with opener.open(request, timeout=60) as response:
                    return response.status, response.read().decode()
            except urllib.error.HTTPError as error:
                return error.code, error.read().decode()

        home = get("/?token=" + url.split("token=", 1)[1])
        if home[0] != 200:
            raise SystemExit(f"studio-smoke: home returned {home[0]}")
        status, body = get("/rhobuilder/api/wallet?network=testnet")
        wallet = json.loads(body)
        if status != 200 or not wallet.get("ok") or not wallet.get("networks"):
            raise SystemExit(f"studio-smoke: wallet state failed: {status} {body[:300]}")
        status, body = post(
            "/rhobuilder/api/wallet/connect", {"ethAddress": f"0x{KNOWN_ETH}"}
        )
        connected = json.loads(body)
        if status != 200 or connected.get("address") != KNOWN_REV:
            raise SystemExit(
                f"studio-smoke: connect failed ({status}): {body[:300]}. "
                "The launcher may have selected a stale rhobuilder binary."
            )
        status, body = post("/rhobuilder/api/wallet/export-keystore", {})
        if status != 409:
            raise SystemExit(f"studio-smoke: locked export returned {status}: {body[:200]}")
        print(f"studio-smoke: ok (port {port}, connect {KNOWN_REV})")
        return opener, base
    finally:
        stop(proc)


if __name__ == "__main__":
    api()
