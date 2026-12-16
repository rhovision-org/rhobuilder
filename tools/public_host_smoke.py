#!/usr/bin/env python3
"""Real-DSH public multi-user smoke.

Starts two real hosted public DSH instances (no model key), then starts the real public
control plane with a mock OAuth IdP and a fake instance helper pointing at those instances.
Logs in as two users, reads the studio catalog through the proxy, checks environment fields,
separate homes/credential stores, scrubbed server-wide keys, and sign-out isolation.

Exit codes: 0 pass, 1 fail, 2 not_run (missing prerequisites, or DSH cannot start when not
run with --require). CI passes --require so a missing/broken DSH install fails.
"""

from __future__ import annotations

import argparse
import http.client
import http.server
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC_HOST = "studio.test"
PUBLIC_ORIGIN = "http://studio.test"
SENTINEL_KEYS = {
    "DEEPSEEK_API_KEY": "sk-public-smoke-sentinel-deepseek",
    "OPENAI_API_KEY": "sk-public-smoke-sentinel-openai",
}


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def request(port: int, path: str, *, method="GET", headers=None, body=None):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=15)
    merged = {"Host": PUBLIC_HOST, **{k: v for k, v in (headers or {}).items() if v}}
    payload = None
    if body is not None:
        payload = json.dumps(body).encode()
        merged.setdefault("Content-Type", "application/json")
        merged["Content-Length"] = str(len(payload))
    try:
        connection.request(method, path, body=payload, headers=merged)
        response = connection.getresponse()
        text = response.read().decode("utf-8", errors="replace")
        header_list = response.getheaders()
        header_map = {name.lower(): value for name, value in header_list}
        set_cookies = [value for name, value in header_list if name.lower() == "set-cookie"]
        try:
            document = json.loads(text)
        except json.JSONDecodeError:
            document = None
        return response.status, header_map, set_cookies, text, document
    finally:
        connection.close()


def cookie_pair(set_cookies, name):
    prefix = f"{name}="
    for raw in set_cookies:
        pair = raw.split(";", 1)[0].strip()
        if pair.startswith(prefix):
            return pair
    return ""


def wait_http(port: int, path: str, timeout: float = 15.0, headers=None) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            status, *_ = request(port, path, headers=headers)
            if status < 500:
                return True
        except OSError:
            pass
        time.sleep(0.1)
    return False


def descendants(pid: int) -> list[int]:
    found: list[int] = []
    stack = [pid]
    while stack:
        current = stack.pop()
        try:
            children = Path(f"/proc/{current}/task/{current}/children").read_text().strip()
        except OSError:
            continue
        for token in children.split():
            try:
                child = int(token)
            except ValueError:
                continue
            found.append(child)
            stack.append(child)
    return found


def environ_has_sentinel(pid: int) -> str | None:
    try:
        raw = Path(f"/proc/{pid}/environ").read_bytes()
    except OSError:
        return None
    entries = raw.split(b"\x00")
    for key, value in SENTINEL_KEYS.items():
        needle = f"{key}={value}".encode()
        if needle in entries:
            return key
    return None


class MockIdp(http.server.BaseHTTPRequestHandler):
    identities: dict[str, dict] = {}
    clients: dict[str, str] = {}

    def log_message(self, *_args):  # noqa: D401
        return

    def reply(self, status: int, value: dict):
        body = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        length = int(self.headers.get("content-length") or 0)
        raw = self.rfile.read(length).decode()
        params = urllib.parse.parse_qs(raw)
        code = (params.get("code") or [""])[0]
        if self.path != "/token" or code not in self.identities:
            self.reply(400, {"error": "invalid_grant"})
            return
        if not (params.get("code_verifier") or [""])[0]:
            self.reply(400, {"error": "missing_verifier"})
            return
        client_id = (params.get("client_id") or [""])[0]
        client_secret = (params.get("client_secret") or [""])[0]
        redirect_uri = (params.get("redirect_uri") or [""])[0]
        if not client_id or not client_secret or not redirect_uri:
            self.reply(400, {"error": "invalid_client"})
            return
        if self.clients.get(client_id) != client_secret:
            self.reply(401, {"error": "invalid_client"})
            return
        self.reply(200, {"access_token": code, "token_type": "bearer"})

    def do_GET(self):
        auth = self.headers.get("authorization", "")
        user_id = auth.split(" ", 1)[1] if auth.startswith("Bearer ") else ""
        identity = self.identities.get(user_id)
        if self.path == "/user":
            if not identity:
                self.reply(401, {"error": "unknown token"})
                return
            self.reply(
                200,
                {
                    "id": identity["subject"],
                    "login": identity["login"],
                    "name": identity["displayName"],
                    "email": None,
                },
            )
            return
        if self.path == "/emails":
            if not identity:
                self.reply(401, {"error": "unknown token"})
                return
            self.reply(
                200,
                [{"email": identity["email"], "primary": True, "verified": True}],
            )
            return
        self.reply(404, {"error": "not found"})


def start_idp():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), MockIdp)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, server.server_address[1]


def write_helper(path: Path) -> None:
    path.write_text(
        """import json, os, sys
from pathlib import Path

map_path, action, user = sys.argv[1:4]
try:
    data = json.loads(Path(map_path).read_text())
except Exception:
    sys.exit(3)
if user not in data:
    sys.exit(3)
if action == "start":
    data[user]["active"] = True
    Path(map_path).write_text(json.dumps(data))
    print("started")
elif action == "stop":
    data[user]["active"] = False
    Path(map_path).write_text(json.dumps(data))
    print("stopped")
elif action == "status":
    active = bool(data[user].get("active"))
    print("active" if active else "inactive")
    sys.exit(0 if active else 3)
elif action == "url":
    if not data[user].get("active"):
        sys.exit(3)
    print(data[user]["launchUrl"])
else:
    sys.exit(2)
""",
        encoding="utf-8",
    )
    path.chmod(0o755)


RAW_DSH_AUTH = "dsh web authentication required"


def check_entry_auth(port: int, launch_url: str) -> str:
    """Exercise the real DSH browser entry routes; return an error string or empty."""
    from urllib.parse import parse_qs, urlparse

    token = (parse_qs(urlparse(launch_url).query).get("token") or [""])[0]
    if not token:
        return "launch URL has no token"
    for path in ("/", "/index.html"):
        status, headers, _cookies, text, _doc = request(
            port, path, headers={"Accept": "text/html"}
        )
        if status != 401 or "text/html" not in headers.get("content-type", ""):
            return f"{path} returned {status} {headers.get('content-type')}"
        if RAW_DSH_AUTH in text or "Sign in required" not in text:
            return f"{path} did not render the actionable sign-in page"
    status, headers, _cookies, text, _doc = request(
        port, "/?token=not-the-launch-token", headers={"Accept": "text/html"}
    )
    if status != 401 or RAW_DSH_AUTH in text or "Sign in required" not in text:
        return "a bad launch token did not render the sign-in page"
    status, headers, _cookies, text, _doc = request(
        port,
        f"/index.html?token={token}",
        headers={"Accept": "text/html"},
    )
    if status != 303 or headers.get("location") != f"/?token={token}":
        return f"/index.html token entry returned {status} {headers.get('location')}"
    status, headers, cookies, text, _doc = request(
        port, f"/?token={token}", headers={"Accept": "text/html"}
    )
    if status != 303 or RAW_DSH_AUTH in text:
        return f"valid token exchange returned {status}"
    if not any(
        str(raw).startswith("dsh-auth-") for raw in cookies
    ):
        return "valid token exchange did not issue a dsh-auth-* cookie"
    status, headers, _cookies, text, _doc = request(
        port, "/", headers={"Host": "untrusted.test", "Accept": "text/html"}
    )
    if status != 403 or RAW_DSH_AUTH in text or "text/html" not in headers.get("content-type", ""):
        return "untrusted Host was not refused with an explanatory page"
    return ""


def find_browser() -> str:
    configured = os.environ.get("CHROME_BIN", "").strip()
    candidates = [configured] if configured else []
    candidates += [
        shutil.which("google-chrome"),
        shutil.which("chromium"),
        shutil.which("chromium-browser"),
        "/snap/bin/chromium",
    ]
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            return candidate
    return ""


def browser_dom(browser: str, url: str, timeout: float = 30.0) -> str:
    with tempfile.TemporaryDirectory(prefix="rhobuilder-browser-") as profile:
        command = [
            browser,
            "--headless",
            "--no-sandbox",
            "--disable-gpu",
            "--disable-dev-shm-usage",
            f"--user-data-dir={profile}",
            "--virtual-time-budget=4000",
            "--dump-dom",
            url,
        ]
        proc = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        return (proc.stdout or "") + "\n" + (proc.stderr or "")


def check_browser_entry(browser: str, port: int, launch_url: str) -> str:
    from urllib.parse import parse_qs, urlparse

    token = (parse_qs(urlparse(launch_url).query).get("token") or [""])[0]
    if not token:
        return "browser launch URL has no token"
    base = f"http://127.0.0.1:{port}"
    for path in ("/", "/index.html"):
        dom = browser_dom(browser, base + path)
        if "Sign in required" not in dom or RAW_DSH_AUTH in dom:
            return f"browser {path} did not show the actionable sign-in page"
    dom = browser_dom(browser, f"{base}/?token=not-the-launch-token")
    if "Sign in required" not in dom or RAW_DSH_AUTH in dom:
        return "browser bad-token entry did not show the actionable sign-in page"
    return ""


def launch_local_instance(user: str, base: Path, port: int, binary: Path, environment: dict):
    home = base / user / "dsh"
    workspace = base / user / "workspace"
    home.mkdir(parents=True, mode=0o700)
    workspace.mkdir(parents=True, mode=0o700)
    url_file = base / user / "url"
    log_path = base / user / "instance.log"
    env = dict(environment)
    env["RHOBUILDER_URL_FILE"] = str(url_file)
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
        "--rhobuilder",
        str(binary),
    ]
    log = log_path.open("w", encoding="utf-8")
    proc = subprocess.Popen(
        command,
        cwd=ROOT,
        env=env,
        stdout=log,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    return {
        "proc": proc,
        "log": log,
        "log_path": log_path,
        "home": home,
        "workspace": workspace,
        "url_file": url_file,
        "port": port,
        "env": env,
    }


def launch_instance(user: str, base: Path, port: int, binary: Path, environment: dict):
    home = base / user / "dsh"
    workspace = base / user / "workspace"
    home.mkdir(parents=True, mode=0o700)
    workspace.mkdir(parents=True, mode=0o700)
    home.chmod(0o700)
    workspace.chmod(0o700)
    url_file = base / user / "url"
    log_path = base / user / "instance.log"
    env = dict(environment)
    env.update(
        {
            "RHOBUILDER_PUBLIC_INSTANCE": "1",
            "RHOBUILDER_PUBLIC_USER": f"{user}@example.com",
            "RHOBUILDER_URL_FILE": str(url_file),
            "DSH_PERMISSION_MODE": "workspace-write",
        }
    )
    env.update(SENTINEL_KEYS)
    legacy = home / ".credentials.yaml"
    legacy.write_text(
        "version: 1\nrefs:\n  DEEPSEEK_API_KEY: smoke-legacy-provider-canary\nrecords: {}\n",
        encoding="utf-8",
    )
    legacy.chmod(0o600)
    command = [
        str(ROOT / "deploy/hosting/run.sh"),
        sys.executable,
        str(ROOT / "tools/launch_dsh.py"),
        "web",
        "--hosted",
        "--environment",
        "public",
        "--dsh-home",
        str(home),
        "--workspace",
        str(workspace),
        "--host",
        "127.0.0.1",
        "--port",
        str(port),
        "--no-open",
        "--public-url",
        PUBLIC_ORIGIN,
        "--trusted-host",
        PUBLIC_HOST,
        "--no-docs-build",
        "--rhobuilder",
        str(binary),
    ]
    log = log_path.open("w", encoding="utf-8")
    proc = subprocess.Popen(
        command,
        cwd=ROOT,
        env=env,
        stdout=log,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    return {
        "proc": proc,
        "log": log,
        "log_path": log_path,
        "home": home,
        "workspace": workspace,
        "url_file": url_file,
        "port": port,
        "env": env,
    }


def wait_url(instance, timeout=180.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if instance["proc"].poll() is not None:
            return None
        if instance["url_file"].is_file():
            value = instance["url_file"].read_text(encoding="utf-8").strip()
            if value:
                if wait_http(instance["port"], "/", timeout=2.0):
                    return value
        time.sleep(0.2)
    return None


def stop_group(proc: subprocess.Popen):
    if proc.poll() is not None:
        return
    try:
        os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
    except ProcessLookupError:
        return
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
        except ProcessLookupError:
            pass
        proc.wait(timeout=5)


def login(port: int, user: str):
    start = request(port, "/oauth/github/start?next=%2F")
    status, headers, cookies, _text, _doc = start
    if status != 302:
        raise RuntimeError(f"{user}: OAuth start returned {status}")
    location = urllib.parse.urlparse(headers.get("location", ""))
    state = urllib.parse.parse_qs(location.query).get("state", [""])[0]
    state_cookie = cookie_pair(cookies, "rb_oauth_state")
    if not state or not state_cookie:
        raise RuntimeError(f"{user}: OAuth start did not return state and cookie")
    callback = request(
        port,
        "/oauth/github/callback?code="
        + urllib.parse.quote(user)
        + "&state="
        + urllib.parse.quote(state),
        headers={"Cookie": state_cookie},
    )
    status, headers, cookies, _text, _doc = callback
    if status != 302 or headers.get("location") != "/starting?next=%2F":
        raise RuntimeError(f"{user}: OAuth callback returned {status} {headers.get('location')}")
    session = cookie_pair(cookies, "rb_public_session")
    if not session:
        raise RuntimeError(f"{user}: no public session cookie")
    status, _headers, _cookies, text, _doc = request(
        port,
        "/starting?next=%2F",
        headers={"Cookie": session},
    )
    if status != 200 or "Starting your isolated studio" not in text:
        raise RuntimeError(f"{user}: starting interstitial returned {status}")
    deadline = time.monotonic() + 60
    phase = ""
    while time.monotonic() < deadline:
        status, _headers, _cookies, text, document = request(
            port,
            "/rhobuilder/api/instance/status",
            headers={"Cookie": session, "Accept": "application/json"},
        )
        if status != 200 or not isinstance(document, dict):
            raise RuntimeError(f"{user}: instance status returned {status}: {text[:300]}")
        phase = document.get("phase")
        if phase == "ready":
            break
        if phase == "error":
            raise RuntimeError(f"{user}: instance failed to start: {document.get('hint')}")
        time.sleep(0.2)
    if phase != "ready":
        raise RuntimeError(f"{user}: instance did not become ready (last phase={phase!r})")
    return session


def tail(path: Path, limit=2000) -> str:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    return text[-limit:]


def not_run(reason: str) -> int:
    print(f"public-host-smoke: not_run ({reason})")
    return 2


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--require", action="store_true", help="fail instead of not_run when DSH is unavailable")
    parser.add_argument("--require-browser", action="store_true", help="fail when no Chromium/Chrome binary is available")
    args = parser.parse_args(argv)

    binary_value = os.environ.get("RHOBUILDER_REAL_CLI")
    candidates = (
        [Path(binary_value)]
        if binary_value
        else [ROOT / "target/debug/rhobuilder", ROOT / "target/release/rhobuilder"]
    )
    binary = next((path for path in candidates if path.is_file() and os.access(path, os.X_OK)), None)
    if binary is None:
        if args.require:
            print("public-host-smoke: fail: rhobuilder CLI binary is missing; build it first", file=sys.stderr)
            return 1
        return not_run("rhobuilder CLI binary is missing")
    if shutil.which("node") is None:
        if args.require:
            print("public-host-smoke: node 24+ is required", file=sys.stderr)
            return 1
        return not_run("node is not installed")

    base = Path(tempfile.mkdtemp(prefix="rhobuilder-public-smoke-"))
    processes: list[subprocess.Popen] = []
    logs: list[Path] = []
    idp_server = None
    try:
        MockIdp.clients = {"smoke-client": "c" * 32}
        MockIdp.identities = {
            "alice": {
                "provider": "github",
                "subject": "smoke-alice",
                "email": "alice@example.com",
                "displayName": "Alice",
                "login": "alice",
            },
            "bob": {
                "provider": "github",
                "subject": "smoke-bob",
                "email": "bob@example.com",
                "displayName": "Bob",
                "login": "bob",
            },
        }
        idp_server, idp_port = start_idp()
        idp_url = f"http://127.0.0.1:{idp_port}"
        environment = dict(os.environ)
        node_dir = str(Path(shutil.which("node")).parent)
        environment["PATH"] = f"{node_dir}:{environment.get('PATH', '')}"

        instances = {}
        ports = {}
        for user in ("alice", "bob"):
            port = free_port()
            ports[user] = port
            instance = launch_instance(user, base, port, binary, environment)
            processes.append(instance["proc"])
            logs.append(instance["log_path"])
            instances[user] = instance
        launch_urls = {}
        for user, instance in instances.items():
            url = wait_url(instance)
            if url is None:
                detail = tail(instance["log_path"])
                if not args.require:
                    return not_run(f"DSH did not start for {user}: {detail[-300:]}")
                print(f"public-host-smoke: fail: DSH did not start for {user}", file=sys.stderr)
                print(detail, file=sys.stderr)
                return 1
            launch_urls[user] = url
            credential_text = (instance["home"] / ".credentials.yaml").read_text(
                encoding="utf-8", errors="replace"
            )
            if "smoke-legacy-provider-canary" in credential_text or "DEEPSEEK_API_KEY" in credential_text:
                print(
                    f"public-host-smoke: fail: {user} legacy provider key was not purged",
                    file=sys.stderr,
                )
                return 1
            descendants_found = descendants(instance["proc"].pid)
            dsh_pids = []
            for pid in descendants_found:
                try:
                    comm = Path(f"/proc/{pid}/comm").read_text(encoding="utf-8").strip()
                    cmdline = Path(f"/proc/{pid}/cmdline").read_bytes().replace(b"\x00", b" ").decode("utf-8", "replace")
                except OSError:
                    continue
                is_wrapper = (
                    "launch_dsh.py" in cmdline
                    or "npm exec" in cmdline
                    or cmdline.startswith("sh ")
                )
                is_dsh_node = (
                    "node" in cmdline
                    and ("dsh" in cmdline or "mcp/server.mjs" in cmdline)
                    and not is_wrapper
                )
                if is_dsh_node:
                    dsh_pids.append(pid)
            if not dsh_pids:
                details = []
                for pid in descendants_found:
                    try:
                        comm = Path(f"/proc/{pid}/comm").read_text(encoding="utf-8").strip()
                        cmdline = Path(f"/proc/{pid}/cmdline").read_bytes().replace(b"\x00", b" ").decode("utf-8", "replace")
                    except OSError:
                        continue
                    details.append(f"{pid}:{comm}:{cmdline[:120]}")
                print(f"public-host-smoke: fail: no DSH node process for {user}: {details}", file=sys.stderr)
                return 1
            for pid in dsh_pids:
                leaked = environ_has_sentinel(pid)
                if leaked:
                    print(
                        f"public-host-smoke: fail: server-wide {leaked} leaked into {user}'s DSH process",
                        file=sys.stderr,
                    )
                    return 1

        for user in ("alice", "bob"):
            problem = check_entry_auth(ports[user], launch_urls[user])
            if problem:
                print(f"public-host-smoke: fail: {user} auth entry: {problem}", file=sys.stderr)
                return 1

        browser = find_browser()
        if not browser and args.require_browser:
            print("public-host-smoke: fail: no Chromium/Chrome binary found", file=sys.stderr)
            return 1
        if browser:
            browser_port = free_port()
            browser_instance = launch_local_instance(
                "browser", base, browser_port, binary, environment
            )
            processes.append(browser_instance["proc"])
            logs.append(browser_instance["log_path"])
            browser_url = wait_url(browser_instance)
            if browser_url is None:
                print("public-host-smoke: fail: browser DSH instance did not start", file=sys.stderr)
                return 1
            problem = check_browser_entry(browser, browser_port, browser_url)
            if problem:
                print(f"public-host-smoke: fail: browser {problem}", file=sys.stderr)
                return 1

        control_dir = base / "control"
        control_dir.mkdir(mode=0o700)
        session_secret = control_dir / "session-secret"
        client_secret = control_dir / "client-secret"
        session_secret.write_text("s" * 64, encoding="utf-8")
        client_secret.write_text("c" * 32, encoding="utf-8")
        session_secret.chmod(0o600)
        client_secret.chmod(0o600)
        users_file = control_dir / "users.json"
        users = {}
        for user in ("alice", "bob"):
            users[user] = {
                "id": user,
                "email": f"{user}@example.com",
                "provider": "github",
                "displayName": user.title(),
                "port": ports[user],
                "home": str(instances[user]["home"]),
                "workspace": str(instances[user]["workspace"]),
                "stateDir": str(base / user / "state"),
                "enabled": True,
            }
        users_file.write_text(
            json.dumps({"schema": "rhobuilder.public-users/v1", "users": users}, indent=2),
            encoding="utf-8",
        )
        users_file.chmod(0o600)
        helper_path = control_dir / "helper.py"
        map_path = control_dir / "instances.json"
        write_helper(helper_path)
        map_path.write_text(
            json.dumps(
                {
                    user: {"active": False, "launchUrl": launch_urls[user]}
                    for user in ("alice", "bob")
                }
            ),
            encoding="utf-8",
        )
        control_port = free_port()
        state_dir = control_dir / "state"
        config = {
            "publicUrl": PUBLIC_ORIGIN,
            "listen": f"127.0.0.1:{control_port}",
            "stateDir": str(state_dir),
            "accountsFile": str(state_dir / "accounts.sqlite3"),
            "usersFile": str(users_file),
            "sessionSecretFile": str(session_secret),
            "idleMinutes": 5,
            "maxActive": 4,
            "startTimeoutMs": 30000,
            "pollMs": 100,
            "oauth": {
                "github": {
                    "clientId": "smoke-client",
                    "clientSecretFile": str(client_secret),
                    "authorizeUrl": f"{idp_url}/authorize",
                    "tokenUrl": f"{idp_url}/token",
                    "userUrl": f"{idp_url}/user",
                    "emailsUrl": f"{idp_url}/emails",
                }
            },
            "instance": {
                "helper": [sys.executable, str(helper_path), str(map_path)],
                "runtimeEnvDir": str(state_dir / "accounts"),
                "privateStateRoot": str(control_dir / "private"),
            },
        }
        config_path = control_dir / "public.json"
        config_path.write_text(json.dumps(config, indent=2), encoding="utf-8")
        config_path.chmod(0o600)
        migration = subprocess.run(
            [
                shutil.which("node") or "node",
                str(ROOT / "deploy/public-hosting/migrate.mjs"),
                "--config",
                str(config_path),
            ],
            cwd=ROOT,
            env=environment,
            capture_output=True,
            text=True,
        )
        if migration.returncode != 0:
            print(
                f"public-host-smoke: fail: legacy account migration failed: {migration.stderr[-500:]}",
                file=sys.stderr,
            )
            return 1
        control_log = control_dir / "control.log"
        logs.append(control_log)
        control_env = dict(environment)
        control_env["RHOBUILDER_PUBLIC_ALLOW_HTTP"] = "1"
        with control_log.open("w", encoding="utf-8") as log_file:
            control_proc = subprocess.Popen(
                [
                    "/bin/bash",
                    str(ROOT / "deploy/public-hosting/run-control-plane.sh"),
                    "--config",
                    str(config_path),
                ],
                cwd=ROOT,
                env=control_env,
                stdout=log_file,
                stderr=subprocess.STDOUT,
                start_new_session=True,
            )
        processes.append(control_proc)
        if not wait_http(control_port, "/healthz", timeout=20.0):
            detail = tail(control_log)
            print(f"public-host-smoke: fail: control plane did not start: {detail[-500:]}", file=sys.stderr)
            return 1

        sessions = {user: login(control_port, user) for user in ("alice", "bob")}
        catalogs = {}
        for user, cookie in sessions.items():
            status, _headers, _cookies, text, document = request(
                control_port,
                "/rhobuilder/api/studio/catalog",
                headers={"Cookie": cookie, "Accept": "application/json"},
            )
            if status != 200 or not isinstance(document, dict):
                print(
                    f"public-host-smoke: fail: {user} catalog returned {status}: {text[:300]}",
                    file=sys.stderr,
                )
                return 1
            catalogs[user] = document
            expected = {
                "environment": "public",
                "signIn": "oauth",
                "publicAccount": f"{user}@example.com",
                "hosted": True,
                "workspace": str(instances[user]["workspace"]),
                "accountUrl": f"{PUBLIC_ORIGIN}/login",
            }
            for key, value in expected.items():
                if document.get(key) != value:
                    print(
                        f"public-host-smoke: fail: {user} catalog {key}={document.get(key)!r}, expected {value!r}",
                        file=sys.stderr,
                    )
                    return 1
            if document.get("memoryCredentials") is not True:
                print(
                    f"public-host-smoke: fail: {user} catalog does not advertise memory-only provider credentials",
                    file=sys.stderr,
                )
                return 1
            if document.get("credentialStore") != "process memory only":
                print(
                    f"public-host-smoke: fail: {user} credentialStore={document.get('credentialStore')!r}",
                    file=sys.stderr,
                )
                return 1
            if document.get("storedKeyRefs") != []:
                print(
                    f"public-host-smoke: fail: {user} storedKeyRefs={document.get('storedKeyRefs')!r}",
                    file=sys.stderr,
                )
                return 1
        if catalogs["alice"].get("dshHome") == catalogs["bob"].get("dshHome"):
            print("public-host-smoke: fail: users share a DSH home", file=sys.stderr)
            return 1
        if catalogs["alice"].get("workspace") == catalogs["bob"].get("workspace"):
            print("public-host-smoke: fail: users share a workspace", file=sys.stderr)
            return 1

        status, _headers, _cookies, _text, document = request(
            control_port,
            "/rhobuilder/api/session/sign-out",
            method="POST",
            headers={
                "Cookie": sessions["alice"],
                "Origin": PUBLIC_ORIGIN,
                "Accept": "application/json",
            },
        )
        if status != 200 or not document.get("signedOut"):
            print(f"public-host-smoke: fail: sign-out returned {status}", file=sys.stderr)
            return 1
        status, *_ = request(
            control_port,
            "/rhobuilder/api/studio/catalog",
            headers={"Cookie": sessions["alice"], "Accept": "application/json"},
        )
        if status != 401:
            print(f"public-host-smoke: fail: signed-out session returned {status}", file=sys.stderr)
            return 1
        status, _headers, _cookies, _text, document = request(
            control_port,
            "/rhobuilder/api/studio/catalog",
            headers={"Cookie": sessions["bob"], "Accept": "application/json"},
        )
        if status != 200 or document.get("publicAccount") != "bob@example.com":
            print("public-host-smoke: fail: Alice's sign-out affected Bob's session", file=sys.stderr)
            return 1

        print(
            json.dumps(
                {
                    "schema": "rhobuilder.public-smoke/v1",
                    "ok": True,
                    "status": "pass",
                    "users": 2,
                    "checks": [
                        "two real public instances",
                        "server-wide keys scrubbed",
                        "oauth control plane login",
                        "auth entry routes render actionable pages",
                        "browser renders actionable auth pages",
                        "distinct homes and memory-only provider credentials",
                        "sign-out isolation",
                    ],
                },
                indent=2,
            )
        )
        return 0
    except Exception as exc:  # noqa: BLE001 - surface any failure with logs
        print(f"public-host-smoke: fail: {exc}", file=sys.stderr)
        for path in logs:
            print(f"--- {path.name} ---", file=sys.stderr)
            print(tail(path), file=sys.stderr)
        return 1
    finally:
        for proc in reversed(processes):
            stop_group(proc)
        if idp_server is not None:
            idp_server.shutdown()
            idp_server.server_close()
        shutil.rmtree(base, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
