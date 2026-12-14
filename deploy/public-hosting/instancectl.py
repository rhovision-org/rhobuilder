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


def main() -> int:
    if len(sys.argv) != 3:
        return 2
    action, user = sys.argv[1], sys.argv[2]
    if action not in ACTIONS or not ID_RE.match(user):
        return 2
    env_file = ENV_DIR / f"{user}.env"
    if env_file.is_symlink() or not env_file.is_file():
        return 3
    unit = f"rhobuilder-public-instance@{user}.service"
    if action == "start":
        return subprocess.run(["/bin/systemctl", "start", unit], check=False).returncode
    if action == "stop":
        return subprocess.run(["/bin/systemctl", "stop", unit], check=False).returncode
    if action == "status":
        result = subprocess.run(
            ["/bin/systemctl", "is-active", unit],
            check=False,
            capture_output=True,
            text=True,
        )
        print(result.stdout.strip())
        return 0 if result.returncode == 0 else 3
    dsh_home = env_value(env_file, "RHOBUILDER_DSH_HOME")
    if not dsh_home.startswith("/"):
        return 3
    home = Path(dsh_home).parent
    url_file = home / ".rhobuilder" / "url"
    try:
        if url_file.is_symlink() or not url_file.is_file():
            return 3
        value = url_file.read_text(encoding="utf-8").strip()
        if not value.startswith(("http://", "https://")):
            return 3
        print(value)
        return 0
    except OSError:
        return 3


if __name__ == "__main__":
    sys.exit(main())
