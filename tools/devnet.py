#!/usr/bin/env python3
"""Safe local-devnet lifecycle and gated onboarding.

This tool inspects a devnet, starts an existing container, waits for health and (with
``--execute``) runs the existing rhobuilder onboarding commands. ``up`` can recreate a
broken devnet from an RNodeRust checkout after explicit consent; it never removes
volumes unless the operator passes ``--fresh``, and it never prints key material.
"""

from __future__ import annotations

import argparse
import json
import os
import shlex
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable

DEFAULT_NODE = "http://localhost:40403"
DEFAULT_CONTAINER = "devnet-bootstrap"
DEFAULT_KEYS = ".ops/devnet/keys.json"
ROOT = Path(__file__).resolve().parent.parent


def probe_node(node: str, timeout: float = 3.0) -> dict[str, Any]:
    """Read the node health. This is a GET; it never submits anything."""
    node = node.rstrip("/")
    try:
        with urllib.request.urlopen(f"{node}/api/v1/status", timeout=timeout) as response:
            status = json.load(response)
    except (urllib.error.URLError, OSError, json.JSONDecodeError) as exc:
        return {
            "reachable": False,
            "healthy": False,
            "node": node,
            "error": str(exc),
        }
    degraded = status.get("degraded", "unknown")
    accepts = bool(status.get("acceptsDeploys", False))
    return {
        "reachable": True,
        "healthy": degraded == "normal" and accepts,
        "node": node,
        "networkId": status.get("networkId"),
        "shardId": status.get("shardId"),
        "latestBlockNumber": status.get("latestBlockNumber"),
        "degraded": degraded,
        "acceptsDeploys": accepts,
    }


def container_status(
    container: str,
    docker: str = "docker",
    run: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
) -> dict[str, Any]:
    """Inspect the named container. Read-only; no create/remove/restart."""
    if shutil.which(docker) is None:
        return {"docker": False, "exists": False, "running": False, "container": container}
    fmt = (
        "{{.State.Status}}|{{.Config.Image}}|"
        "{{if .State.Health}}{{.State.Health.Status}}{{end}}|"
        "{{range $p,$v := .HostConfig.PortBindings}}{{$p}}->{{range $v}}{{.HostPort}}{{end}} {{end}}"
    )
    try:
        result = run(
            [docker, "inspect", container, "--format", fmt],
            capture_output=True,
            text=True,
            timeout=10,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return {
            "docker": True,
            "exists": False,
            "running": False,
            "container": container,
            "error": str(exc),
        }
    if result.returncode != 0:
        return {
            "docker": True,
            "exists": False,
            "running": False,
            "container": container,
            "error": (result.stderr or "").strip()[:500],
        }
    parts = (result.stdout or "").strip().split("|")
    state = parts[0] if parts else "unknown"
    return {
        "docker": True,
        "exists": True,
        "running": state == "running",
        "state": state,
        "image": parts[1] if len(parts) > 1 else "",
        "health": parts[2] if len(parts) > 2 else "",
        "ports": (parts[3] if len(parts) > 3 else "").strip(),
        "container": container,
    }


def genesis_status(
    container: str,
    docker: str = "docker",
    run: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
) -> dict[str, Any]:
    """Read the /genesis bind mount. A deleted tmp source leaves an empty read-only dir."""
    try:
        result = run(
            [
                docker,
                "inspect",
                container,
                "--format",
                '{{range .Mounts}}{{if eq .Destination "/genesis"}}{{.Source}}|{{.RW}}{{end}}{{end}}',
            ],
            capture_output=True,
            text=True,
            timeout=10,
        )
    except (OSError, subprocess.TimeoutExpired):
        return {"destination": "/genesis", "exists": False, "empty": True, "readonly": True}
    if result.returncode != 0 or not (result.stdout or "").strip():
        return {"destination": "/genesis", "exists": False, "empty": True, "readonly": True}
    source, _, rw = (result.stdout or "").strip().partition("|")
    path = Path(source)
    exists = path.is_dir()
    empty = True
    if exists:
        try:
            empty = not any(path.iterdir())
        except OSError:
            empty = True
    return {
        "destination": "/genesis",
        "source": source,
        "exists": exists,
        "empty": empty,
        "readonly": rw.strip() == "false",
    }


def docker_daemon_down(info: dict[str, Any]) -> bool:
    error = str(info.get("error") or "").lower()
    return any(
        fragment in error
        for fragment in (
            "cannot connect to the docker daemon",
            "is the docker daemon running",
            "permission denied while trying to connect to the docker daemon",
        )
    )


def status(
    container: str = DEFAULT_CONTAINER,
    node: str = DEFAULT_NODE,
    docker: str = "docker",
    probe: Callable[[str], dict[str, Any]] = probe_node,
    run: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
) -> dict[str, Any]:
    node_status = probe(node)
    container_info = container_status(container, docker=docker, run=run)
    daemon_down = bool(container_info.get("docker")) and docker_daemon_down(container_info)
    healthy = bool(node_status.get("healthy"))
    genesis = (
        genesis_status(container, docker=docker, run=run)
        if container_info.get("exists")
        else {"destination": "/genesis", "exists": False, "empty": True, "readonly": True}
    )
    needs_bootstrap = bool(
        not daemon_down
        and (
            not container_info.get("exists")
            or genesis.get("empty")
            or not genesis.get("exists")
        )
    )
    prefix = container.removesuffix("-bootstrap") or "devnet"
    up_command = (
        f"python3 tools/devnet.py up --execute --consent local-devnet"
        if prefix == "devnet"
        else f"python3 tools/devnet.py --container {container} up --execute --consent local-devnet"
    )
    if not container_info.get("docker"):
        next_command = "install Docker, or set RHOBUILDER_NODE to a remote devnet"
    elif daemon_down:
        next_command = (
            "start the Docker daemon (for example: sudo systemctl start docker) and retry; "
            "do not recreate the devnet"
        )
    elif needs_bootstrap:
        next_command = up_command
    elif not container_info.get("running"):
        # Global options must precede the subcommand or argparse rejects the hint.
        next_command = f"python3 tools/devnet.py --container {container} start"
    elif not healthy:
        next_command = f"python3 tools/devnet.py --node {node} wait"
    else:
        next_command = "python3 tools/devnet.py onboard --json"
    return {
        "schema": "rhobuilder.devnet-status/v1",
        "ok": healthy,
        "container": container_info,
        "daemonDown": daemon_down,
        "genesis": genesis,
        "node": node_status,
        "healthy": healthy,
        "needsBootstrap": needs_bootstrap,
        "canStart": bool(
            container_info.get("exists")
            and not container_info.get("running")
            and not needs_bootstrap
        ),
        "nextCommand": next_command,
        "note": (
            "start only starts the existing container; up recreates a broken devnet from "
            "RNodeRust after consent and keeps volumes unless --fresh is passed"
        ),
    }


def wait_for_health(
    node: str,
    timeout: float,
    interval: float = 1.0,
    probe: Callable[[str], dict[str, Any]] = probe_node,
    progress: Callable[[str, int, float, dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    deadline = time.monotonic() + max(1.0, timeout)
    last = probe(node)
    attempt = 0
    if progress is not None:
        progress(node, attempt, max(0.0, deadline - time.monotonic()), last)
    while not last.get("healthy") and time.monotonic() < deadline:
        time.sleep(min(interval, max(0.0, deadline - time.monotonic())))
        last = probe(node)
        attempt += 1
        if progress is not None:
            progress(node, attempt, max(0.0, deadline - time.monotonic()), last)
    return last


def start(
    container: str = DEFAULT_CONTAINER,
    node: str = DEFAULT_NODE,
    docker: str = "docker",
    dry_run: bool = False,
    timeout: float = 120.0,
    probe: Callable[[str], dict[str, Any]] = probe_node,
    run: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
) -> dict[str, Any]:
    current = status(container, node, docker=docker, probe=probe, run=run)
    if dry_run:
        return {
            "schema": "rhobuilder.devnet-start/v1",
            "ok": True,
            "dryRun": True,
            "command": [docker, "start", container],
            "status": current,
            "hint": current.get("nextCommand"),
            "note": "dry run; nothing changed",
        }
    if not current["container"].get("docker"):
        return {
            "schema": "rhobuilder.devnet-start/v1",
            "ok": False,
            "error": "docker is not installed",
            "status": current,
        }
    if not current["container"].get("exists"):
        return {
            "schema": "rhobuilder.devnet-start/v1",
            "ok": False,
            "error": "the devnet container does not exist",
            "hint": current.get("nextCommand"),
            "status": current,
        }
    if current.get("needsBootstrap"):
        return {
            "schema": "rhobuilder.devnet-start/v1",
            "ok": False,
            "error": "the devnet container needs a fresh bootstrap",
            "hint": current.get("nextCommand"),
            "status": current,
        }
    if current["container"].get("running") and current.get("healthy"):
        return {
            "schema": "rhobuilder.devnet-start/v1",
            "ok": True,
            "state": "already_running",
            "status": current,
        }
    if not current["container"].get("running"):
        try:
            result = run([docker, "start", container], capture_output=True, text=True, timeout=30)
        except (OSError, subprocess.TimeoutExpired) as exc:
            return {
                "schema": "rhobuilder.devnet-start/v1",
                "ok": False,
                "error": str(exc),
                "status": current,
            }
        if result.returncode != 0:
            return {
                "schema": "rhobuilder.devnet-start/v1",
                "ok": False,
                "error": (result.stderr or "").strip()[:500],
                "status": current,
            }
    node_status = wait_for_health(node, timeout, probe=probe)
    healthy = bool(node_status.get("healthy"))
    return {
        "schema": "rhobuilder.devnet-start/v1",
        "ok": healthy,
        "state": "started" if healthy else "unhealthy",
        "node": node_status,
        **(
            {}
            if healthy
            else {
                "hint": (
                    f"the container started but {node} is not healthy; wait for it or inspect "
                    "the container logs before recreating anything"
                ),
                "nextCommand": f"python3 tools/devnet.py --node {node} wait",
            }
        ),
    }


def resolve_checkout(explicit: str | None = None) -> Path | None:
    """Find an RNodeRust checkout with tools/devnet.sh; never modify it."""
    candidates: list[Path] = []
    if explicit:
        candidates.append(Path(explicit).expanduser())
    if os.environ.get("RHOBUILDER_RNODE_RUST"):
        candidates.append(Path(os.environ["RHOBUILDER_RNODE_RUST"]).expanduser())
    candidates.extend([ROOT.parent / "RNodeRust", Path.home() / "RNodeRust"])
    for candidate in candidates:
        if (candidate / "tools" / "devnet.sh").is_file():
            return candidate.resolve()
    return None


def up(
    container: str = DEFAULT_CONTAINER,
    node: str = DEFAULT_NODE,
    docker: str = "docker",
    checkout: str | None = None,
    execute: bool = False,
    consent: str = "",
    fresh: bool = False,
    timeout: float = 240.0,
    probe: Callable[[str], dict[str, Any]] = probe_node,
    run: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
) -> dict[str, Any]:
    """Recreate a broken devnet from RNodeRust after explicit consent; volumes survive."""
    current = status(container, node, docker=docker, probe=probe, run=run)
    root = resolve_checkout(checkout)
    prefix = container.removesuffix("-bootstrap") or "devnet"
    script = str(root / "tools" / "devnet.sh") if root else ""
    down = [script, "down"] if script else []
    bring_up = [script, "up", *(["--fresh"] if fresh else [])] if script else []
    result: dict[str, Any] = {
        "schema": "rhobuilder.devnet-up/v1",
        "ok": True,
        "dryRun": not execute,
        "checkout": str(root) if root else "",
        "commands": [command for command in (down, bring_up) if command],
        "fresh": fresh,
        "status": current,
        "note": (
            "down removes devnet containers but keeps volumes; up recreates them. "
            "Nothing is deployed, signed or onboarded."
        ),
    }
    if not execute:
        return result
    if consent != "local-devnet":
        return {
            **result,
            "ok": False,
            "error": "devnet up requires --consent local-devnet",
        }
    if not current["container"].get("docker"):
        return {**result, "ok": False, "error": "docker is not installed"}
    if root is None:
        return {
            **result,
            "ok": False,
            "error": "no RNodeRust checkout with tools/devnet.sh was found",
            "hint": "Clone RNodeRust, or pass --checkout /path/to/RNodeRust",
        }
    if current.get("healthy") and not fresh:
        return {**result, "ok": True, "state": "already_running"}
    env = dict(os.environ)
    env["DEVNET_PREFIX"] = prefix
    # A stopped-but-repairable container only needs start; a broken one is recreated.
    if current.get("canStart") and not fresh:
        started = start(
            container,
            node,
            docker=docker,
            timeout=timeout,
            probe=probe,
            run=run,
        )
        if started.get("ok"):
            return {**result, "ok": True, "state": "started", "node": started.get("node")}
    for command in (down, bring_up):
        if not command:
            continue
        try:
            step = run(command, cwd=str(root), env=env, capture_output=True, text=True, timeout=timeout)
        except (OSError, subprocess.TimeoutExpired) as exc:
            return {**result, "ok": False, "error": str(exc)}
        if step.returncode != 0:
            return {
                **result,
                "ok": False,
                "error": (step.stderr or step.stdout or "").strip()[-500:],
                "command": command,
            }
    node_status = wait_for_health(node, timeout, probe=probe)
    return {
        **result,
        "ok": bool(node_status.get("healthy")),
        "state": "up" if node_status.get("healthy") else "unhealthy",
        "node": node_status,
    }


def resolve_cli(explicit: str | None = None) -> Path | None:
    candidates = []
    if explicit:
        candidates.append(Path(explicit))
    if os.environ.get("RHOBUILDER_BIN"):
        candidates.append(Path(os.environ["RHOBUILDER_BIN"]))
    candidates.extend(
        [
            ROOT / "bin" / "rhobuilder",
            ROOT / "target" / "release" / "rhobuilder",
            ROOT / "target" / "debug" / "rhobuilder",
        ]
    )
    for candidate in candidates:
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return candidate
    return None


def onboarding_commands(cli: Path, keys: Path, force: bool = False) -> list[list[str]]:
    commands = []
    keygen = [str(cli), "--json", "baseline", "keygen", "--network", "devnet", "--out", str(keys)]
    if force:
        keygen.append("--force")
    commands.append(keygen)
    commands.append(
        [str(cli), "--json", "baseline", "fund", "--network", "devnet", "--keys", str(keys), "--execute"]
    )
    commands.append(
        [str(cli), "--json", "baseline", "run", "--network", "devnet", "--keys", str(keys), "--execute"]
    )
    commands.append(
        [str(cli), "--json", "baseline", "verify", "--network", "devnet", "--deep", "--keys", str(keys)]
    )
    return commands


def _brief(document: str) -> str:
    text = document.strip()
    if not text:
        return ""
    try:
        value = json.loads(text)
    except json.JSONDecodeError:
        return text[:500]
    if isinstance(value, dict):
        error = value.get("error")
        if isinstance(error, dict):
            return str(error.get("hint") or error.get("message") or "command failed")[:500]
        if "ok" in value:
            return f"ok={value.get('ok')}"
    return text[:500]


def onboard(
    container: str = DEFAULT_CONTAINER,
    node: str = DEFAULT_NODE,
    keys: Path = Path(DEFAULT_KEYS),
    cli: Path | None = None,
    execute: bool = False,
    force: bool = False,
    start_node: bool = True,
    timeout: float = 120.0,
    docker: str = "docker",
    probe: Callable[[str], dict[str, Any]] = probe_node,
    run: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
) -> dict[str, Any]:
    resolved = cli or resolve_cli()
    if resolved is None:
        return {
            "schema": "rhobuilder.devnet-onboard/v1",
            "ok": False,
            "error": "rhobuilder binary not found; use --rhobuilder, RHOBUILDER_BIN, bin/rhobuilder or target/release/rhobuilder",
        }
    commands = onboarding_commands(resolved, keys, force=force)
    if not execute:
        return {
            "schema": "rhobuilder.devnet-onboard/v1",
            "ok": True,
            "execute": False,
            "keys": str(keys),
            "keygenNeeded": force or not keys.is_file(),
            "commands": [shlex.join(command) for command in commands],
            "note": "dry run; pass --execute to run the devnet onboarding. Testnet is refused.",
        }
    current = status(container, node, docker=docker, probe=probe, run=run)
    if not current["container"].get("exists"):
        return {
            "schema": "rhobuilder.devnet-onboard/v1",
            "ok": False,
            "error": "the local devnet container is missing",
            "hint": current.get("nextCommand"),
            "status": current,
        }
    if start_node and not current.get("healthy"):
        started = start(
            container, node, docker=docker, timeout=timeout, probe=probe, run=run
        )
        if not started.get("ok"):
            return {
                "schema": "rhobuilder.devnet-onboard/v1",
                "ok": False,
                "error": "the local devnet is not healthy",
                "start": started,
            }
        current = status(container, node, docker=docker, probe=probe, run=run)
    if not current.get("healthy"):
        return {
            "schema": "rhobuilder.devnet-onboard/v1",
            "ok": False,
            "error": "the local devnet is not healthy; refusing to onboard",
            "status": current,
        }
    steps = []
    for command in commands:
        name = command[3] if len(command) > 3 else "command"
        if name == "keygen" and keys.is_file() and not force:
            steps.append({"step": "keygen", "status": "skipped", "detail": "key file already exists"})
            continue
        try:
            result = run(command, capture_output=True, text=True, timeout=600)
        except (OSError, subprocess.TimeoutExpired) as exc:
            steps.append({"step": name, "status": "fail", "detail": str(exc)[:500]})
            return {
                "schema": "rhobuilder.devnet-onboard/v1",
                "ok": False,
                "error": f"{name} failed to start",
                "steps": steps,
            }
        detail = _brief(result.stdout or result.stderr or "")
        steps.append(
            {
                "step": name,
                "status": "pass" if result.returncode == 0 else "fail",
                "detail": detail,
            }
        )
        if result.returncode != 0:
            return {
                "schema": "rhobuilder.devnet-onboard/v1",
                "ok": False,
                "error": f"{name} failed",
                "steps": steps,
            }
    return {
        "schema": "rhobuilder.devnet-onboard/v1",
        "ok": True,
        "execute": True,
        "keys": str(keys),
        "steps": steps,
        "note": "devnet only; no live network was touched",
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true", help="emit one JSON envelope")
    parser.add_argument("--node", default=os.environ.get("RHOBUILDER_NODE", DEFAULT_NODE))
    parser.add_argument(
        "--container", default=os.environ.get("RHOBUILDER_CONTAINER", DEFAULT_CONTAINER)
    )
    parser.add_argument("--docker", default="docker")
    sub = parser.add_subparsers(dest="command", required=True)

    def add_json(parser: argparse.ArgumentParser) -> None:
        parser.add_argument("--json", action="store_true", default=argparse.SUPPRESS)

    status_parser = sub.add_parser("status", help="read-only container and node status")
    add_json(status_parser)
    status_parser.set_defaults(action="status")

    start_parser = sub.add_parser("start", help="start the existing devnet container")
    add_json(start_parser)
    start_parser.add_argument("--dry-run", action="store_true")
    start_parser.add_argument("--timeout", type=float, default=120.0)
    start_parser.set_defaults(action="start")

    wait_parser = sub.add_parser("wait", help="wait for node health")
    add_json(wait_parser)
    wait_parser.add_argument("--timeout", type=float, default=120.0)
    wait_parser.set_defaults(action="wait")

    up_parser = sub.add_parser(
        "up",
        aliases=["bootstrap"],
        help="recreate a broken devnet from RNodeRust after explicit consent",
    )
    add_json(up_parser)
    up_parser.add_argument("--execute", action="store_true")
    up_parser.add_argument("--consent", default="")
    up_parser.add_argument("--fresh", action="store_true")
    up_parser.add_argument("--checkout", default=None)
    up_parser.add_argument("--timeout", type=float, default=240.0)
    up_parser.set_defaults(action="up")

    onboard_parser = sub.add_parser("onboard", help="dry-run or execute devnet onboarding")
    add_json(onboard_parser)
    onboard_parser.add_argument("--execute", action="store_true")
    onboard_parser.add_argument("--keys", type=Path, default=Path(DEFAULT_KEYS))
    onboard_parser.add_argument("--rhobuilder", default=None)
    onboard_parser.add_argument("--force", action="store_true")
    onboard_parser.add_argument("--no-start", action="store_true")
    onboard_parser.add_argument("--timeout", type=float, default=120.0)
    onboard_parser.set_defaults(action="onboard")

    args = parser.parse_args(argv)
    if args.action == "status":
        value = status(args.container, args.node, docker=args.docker)
        code = 0 if value.get("healthy") else 4
    elif args.action == "start":
        value = start(
            args.container,
            args.node,
            docker=args.docker,
            dry_run=args.dry_run,
            timeout=args.timeout,
        )
        code = 0 if value.get("ok") else 2
    elif args.action == "wait":
        progress = None
        if not args.json:
            def progress(node, attempt, remaining, value):
                if attempt == 0 or attempt % 5 == 0:
                    state = "healthy" if value.get("healthy") else "not healthy"
                    print(
                        f"devnet wait: {node} {state} (attempt {attempt}, {remaining:.0f}s left)",
                        flush=True,
                    )

        value = wait_for_health(args.node, args.timeout, progress=progress)
        code = 0 if value.get("healthy") else 4
    elif args.action == "up":
        value = up(
            args.container,
            args.node,
            docker=args.docker,
            checkout=args.checkout,
            execute=args.execute,
            consent=args.consent,
            fresh=args.fresh,
            timeout=args.timeout,
        )
        code = 0 if value.get("ok") else 2
    else:
        value = onboard(
            args.container,
            args.node,
            keys=args.keys,
            cli=resolve_cli(args.rhobuilder),
            execute=args.execute,
            force=args.force,
            start_node=not args.no_start,
            timeout=args.timeout,
            docker=args.docker,
        )
        code = 0 if value.get("ok") else 2
    if args.json:
        print(json.dumps(value, indent=2))
    else:
        if code != 0:
            error = value.get("error")
            if isinstance(error, str) and "consent" in error.lower():
                headline = f"devnet {args.action}: consent required"
            else:
                headline = f"devnet {args.action}: setup required"
        elif value.get("dryRun") is True or value.get("execute") is False:
            headline = f"devnet {args.action}: dry run; nothing executed"
        else:
            headline = f"devnet {args.action}: ok"
        print(headline)
        print(json.dumps(value, indent=2))
    return code


if __name__ == "__main__":
    sys.exit(main())
