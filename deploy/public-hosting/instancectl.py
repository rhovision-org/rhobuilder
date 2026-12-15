#!/usr/bin/env python3
"""Root-owned narrow helper for the public control plane.

Only four fixed actions are accepted for a validated user id that has an instance env file:
start/stop/status a systemd template unit and read that instance's launch-token URL. No user
input is interpolated into a shell.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ENV_DIR = Path("/etc/rhobuilder/public-users")
SYSTEMCTL = "/bin/systemctl"
ID_RE = re.compile(r"^[a-z_][a-z0-9_-]{0,31}$")
ACTIONS = {"start", "stop", "status", "url"}


def env_value(path: Path, key: str) -> str:
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith(f"{key}="):
            value = line.split("=", 1)[1].strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            return value
    return ""


def valid_user(user: str) -> bool:
    return isinstance(user, str) and bool(ID_RE.match(user))


def safe_home(value: str) -> Path | None:
    if not value.startswith("/") or "\x00" in value or "\n" in value:
        return None
    path = Path(value)
    if ".." in path.parts:
        return None
    return path.parent


def run(
    argv: list[str],
    *,
    env_dir: Path | None = None,
    systemctl: str | None = None,
) -> int:
    if len(argv) != 2:
        return 2
    action, user = argv
    if action not in ACTIONS or not valid_user(user):
        return 2
    base = Path(env_dir) if env_dir is not None else ENV_DIR
    env_file = base / f"{user}.env"
    if env_file.is_symlink() or not env_file.is_file():
        return 3
    try:
        env_stat = env_file.stat()
    except OSError:
        return 3
    if env_stat.st_mode & 0o077:
        return 3
    if env_dir is None and env_stat.st_uid != 0:
        return 3
    binary = systemctl or SYSTEMCTL
    unit = f"rhobuilder-public-instance@{user}.service"
    if action == "start":
        return subprocess.run([binary, "start", unit], check=False).returncode
    if action == "stop":
        return subprocess.run([binary, "stop", unit], check=False).returncode
    if action == "status":
        result = subprocess.run(
            [binary, "is-active", unit],
            check=False,
            capture_output=True,
            text=True,
        )
        print(result.stdout.strip())
        return 0 if result.returncode == 0 else 3
    home = safe_home(env_value(env_file, "RHOBUILDER_DSH_HOME"))
    if home is None:
        return 3
    url_file = home / ".rhobuilder" / "url"
    try:
        if url_file.is_symlink() or not url_file.is_file():
            return 3
        value = url_file.read_text(encoding="utf-8").strip()
        if not value.startswith(("http://", "https://")):
            return 3
        if any(char in value for char in ("\x00", "\n", "\r")):
            return 3
        print(value)
        return 0
    except OSError:
        return 3


def main(argv: list[str] | None = None) -> int:
    return run(list(sys.argv[1:] if argv is None else argv))


if __name__ == "__main__":
    sys.exit(main())
