#!/usr/bin/env python3
"""Launch DeepSeek Harness with rhobuilder's plugin, skills and presets.

Adapted from the azoth integration's launcher (AGPL-3.0-or-later, commit 8b7810ee):
the generation/`--check` split, shipped-profile overlays and skill export shape are
reused; the azoth-specific prompts, HAZOP presets and calculation bridge are not.

    python3 tools/launch_dsh.py --check --json
    python3 tools/launch_dsh.py --print-config headless
    python3 tools/launch_dsh.py                    # the studio
    python3 tools/launch_dsh.py --headless "Design a bookable service"

`--check` and `--print-config` are read-only. A real launch pins the checkout as the DSH
workspace, exports skills to `.dsh/skills/`, writes `.dsh/patches/rhobuilder-<mode>.yml`,
and starts the shipped `web` profile with `--patch`. `headless` remains an automation
escape hatch, not a user-facing mode. Keys, sessions and the workspace pin live in the DSH
home: `--dsh-home`, else `DSH_HOME`, else `~/.dsh`. A legacy checkout-local `.dsh-home` is
used only when it holds the selected provider key, and is reported, never copied.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import re
import shutil
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import tomllib
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlsplit

import devnet

ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT / "agents" / "deepseek" / "harness.toml"
CHECK_SCHEMA = "rhobuilder.dsh-check/v1"
MODES = ("web", "headless")
WORK_MODES = ("vibe", "sysdev", "end-to-end")
LEAN_HINT = (
    'curl https://elan.lean-lang.org/elan-init.sh -sSf | sh -s -- -y && '
    'source "$HOME/.elan/env" && '
    "elan toolchain install leanprover/lean4:v4.12.0"
)
DOCKER_HINT = (
    "Install Docker Engine and start the daemon; `docker info` must succeed. "
    "Then start the local devnet with `python3 tools/devnet.py start`."
)
WORKSPACE_DOMAIN = "workspace"
WORKSPACE_VERSION = 2
WORKSPACE_TITLE = "rhobuilder"
TOKEN_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
WILDCARD_HOSTS = {"0.0.0.0", "::", "[::]", "*"}
HOSTED_ENV_REFS = {
    "DEEPSEEK_API_KEY",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "MOONSHOT_API_KEY",
    "MINIMAX_API_KEY",
    "RHOBUILDER_DSH_API_KEY",
}


@dataclass(frozen=True)
class Command:
    argv: list[str]
    kind: str

    def with_args(self, *extra: str) -> "Command":
        return Command([*self.argv, *extra], self.kind)

    def __str__(self) -> str:
        return " ".join(self.argv)


def which(name: str) -> Path | None:
    found = shutil.which(name)
    return Path(found) if found else None


def load_config(path: Path = CONFIG_PATH) -> dict[str, Any]:
    return tomllib.loads(path.read_text(encoding="utf-8"))


REQUIRED_CLI_FEATURES = frozenset(
    {
        "wallet-address",
        "wallet-balance-address",
        "wallet-fund-address",
        "wallet-export-keystore",
    }
)


def _cli_feature_probe(cli: "Command", args: argparse.Namespace) -> set[str] | None:
    """Read the CLI's advertised features, or probe subcommand help for older binaries.

    A stale binary passes `version`; it must not be handed to the studio, which calls the
    new wallet subcommands. The help probes are side-effect-free and need no node or wallet.
    """
    try:
        proc = _run(cli.with_args("--json", "version"), timeout=args.timeout)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if proc.returncode != 0:
        return None
    try:
        document = json.loads(proc.stdout)
    except json.JSONDecodeError:
        return None
    features = document.get("features")
    if isinstance(features, list):
        return {str(item) for item in features}

    found: set[str] = set()
    probes = {
        "wallet-address": ("wallet", "address", "--help"),
        "wallet-balance-address": ("wallet", "balance", "--help"),
        "wallet-fund-address": ("wallet", "fund", "--help"),
        "wallet-export-keystore": ("wallet", "export-keystore", "--help"),
    }
    for feature, argv in probes.items():
        try:
            help_proc = _run(cli.with_args(*argv), timeout=args.timeout)
        except (OSError, subprocess.TimeoutExpired):
            continue
        if help_proc.returncode != 0:
            continue
        text = help_proc.stdout + help_proc.stderr
        if feature in ("wallet-address", "wallet-export-keystore"):
            found.add(feature)
        elif "--address" in text:
            found.add(feature)
    return found


def _cli_capable(cli: "Command", args: argparse.Namespace) -> tuple[bool, str]:
    features = _cli_feature_probe(cli, args)
    if features is None:
        return False, "did not answer version/help"
    missing = REQUIRED_CLI_FEATURES - features
    if missing:
        return False, "missing " + ", ".join(sorted(missing))
    return True, ""


def _choose_cli(
    candidates: list[Path], probe: Callable[[Path], tuple[bool, str]]
) -> tuple[Path | None, str]:
    """Pick the first capable candidate and explain skipped stale ones."""
    notes: list[str] = []
    for candidate in candidates:
        capable, detail = probe(candidate)
        if capable:
            return candidate, "; ".join(notes)
        notes.append(f"{candidate} is stale ({detail})")
    return None, "; ".join(notes)


def resolve_rhobuilder(args: argparse.Namespace) -> Command | None:
    cached = getattr(args, "_rhobuilder_resolved", None)
    if cached is not None:
        return cached[0]

    def explicit_note(message: str) -> None:
        args.rhobuilder_note = message
        args._rhobuilder_resolved = (None, message)

    explicit: list[Path] = []
    if args.rhobuilder:
        explicit.append(Path(args.rhobuilder))
    if os.environ.get("RHOBUILDER_BIN"):
        explicit.append(Path(os.environ["RHOBUILDER_BIN"]))
    for candidate in explicit:
        if candidate.is_file() and os.access(candidate, os.X_OK):
            cli = Command([str(candidate.resolve())], "binary")
            capable, detail = _cli_capable(cli, args)
            if capable:
                args._rhobuilder_resolved = (cli, "")
                return cli
            explicit_note(
                f"{candidate} is not usable: {detail}. Rebuild with "
                "`cargo build --release -p rhobuilder-cli`, or pass a capable "
                "--rhobuilder <binary>."
            )
            return None
        explicit_note(
            f"{candidate} is not an executable file; refusing to substitute a "
            "different runtime. Fix the path or omit the flag."
        )
        return None

    auto = [
        ROOT / "target" / "release" / "rhobuilder",
        ROOT / "target" / "debug" / "rhobuilder",
    ]
    auto = [path for path in auto if path.is_file() and os.access(path, os.X_OK)]
    chosen, note = _choose_cli(
        auto, lambda path: _cli_capable(Command([str(path.resolve())], "binary"), args)
    )
    if chosen is not None:
        cli = Command([str(chosen.resolve())], "binary")
        args.rhobuilder_note = note
        args._rhobuilder_resolved = (cli, note)
        return cli

    found = which("rhobuilder")
    if found is not None:
        cli = Command([str(found.resolve())], "binary")
        capable, detail = _cli_capable(cli, args)
        if capable:
            args.rhobuilder_note = note
            args._rhobuilder_resolved = (cli, note)
            return cli
        note = "; ".join(filter(None, [note, f"{found} is stale ({detail})"]))

    if which("cargo"):
        cli = Command(
            ["cargo", "run", "-q", "-p", "rhobuilder-cli", "--"], "cargo"
        )
        args.rhobuilder_note = note
        args._rhobuilder_resolved = (cli, note)
        return cli

    args.rhobuilder_note = "; ".join(
        filter(None, [note, "no capable rhobuilder CLI and no cargo"])
    )
    args._rhobuilder_resolved = (None, args.rhobuilder_note)
    return None


def resolve_dsh(args: argparse.Namespace, config: dict[str, Any]) -> Command | None:
    candidates: list[str] = []
    if args.dsh:
        candidates.append(args.dsh)
    for env in ("RHOBUILDER_DSH", "DSH_BIN", "AZOTH_DSH"):
        if os.environ.get(env):
            candidates.append(os.environ[env])
    found = which("dsh")
    if found:
        candidates.append(str(found))
    for candidate in candidates:
        path = Path(candidate)
        if path.is_file() and os.access(path, os.X_OK):
            return Command([str(path.resolve())], "binary")
        # Allow a command with arguments, e.g. "npx --yes @deepseek-ai/dsh@x".
        parts = candidate.split()
        if len(parts) > 1 and which(parts[0]):
            return Command(parts, "command")
    if not args.no_npx and which("npx"):
        version = str(config["harness"]["dsh_version"])
        return Command(["npx", "--yes", f"@deepseek-ai/dsh@{version}"], "npx")
    return None


def resolve_node(args: argparse.Namespace) -> Path | None:
    if args.node:
        return Path(args.node)
    return which("node")


def explicit_path_error(args: argparse.Namespace) -> str | None:
    """Refuse an explicitly named runtime instead of silently substituting a fallback."""
    for flag, value in (
        ("--rhobuilder", getattr(args, "rhobuilder", None)),
        ("--node", getattr(args, "node", None)),
        ("--dsh", getattr(args, "dsh", None)),
    ):
        if not value:
            continue
        parts = str(value).split()
        if flag == "--dsh" and len(parts) > 1 and which(parts[0]):
            continue
        candidate = Path(parts[0]).expanduser()
        if not candidate.is_file() or not os.access(candidate, os.X_OK):
            return (
                f"{flag} {value!r} is not an executable file; refusing to substitute "
                "a different runtime. Fix the path or omit the flag."
            )
    return None


def _probe_mcp_binary(args: argparse.Namespace, config: dict[str, Any]) -> Check | None:
    """Lightweight launch check: the server and the --binary it will call exist."""
    try:
        row = _mcp_row(args, config)
    except FileNotFoundError as exc:
        return Check("mcp", "fail", str(exc))
    if row is None:
        return None
    argv = row["config"]["args"]
    server = Path(argv[0]) if argv else None
    if server is None or not server.is_file():
        return Check("mcp", "fail", f"MCP server {server} is missing")
    binary = argv[2] if len(argv) > 2 else ""
    if binary and not (Path(binary).is_file() and os.access(binary, os.X_OK)):
        if which(binary) is None:
            return Check(
                "mcp",
                "fail",
                f"rhobuilder binary {binary!r} is not runnable; every MCP tool call would fail",
            )
    return Check("mcp", "ok", "server and rhobuilder binary are present")


def environment_of(args: argparse.Namespace) -> str:
    value = getattr(args, "environment", None)
    if value:
        return str(value)
    return "private-hosted" if getattr(args, "hosted", False) else "local"


def child_env(args: argparse.Namespace, mode: str) -> dict[str, str]:
    env = dict(os.environ)
    env.setdefault("DSH_PERMISSION_MODE", args.permission_mode)
    env["DSH_HOME"] = str(home_path(args))
    env.setdefault("PYTHONDONTWRITEBYTECODE", "1")
    workspace = getattr(args, "workspace", None)
    env.setdefault(
        "RHOBUILDER_WORKSPACE",
        str(Path(workspace).expanduser().resolve()) if workspace else str(ROOT),
    )
    if getattr(args, "hosted", False) or mode == "web":
        # Interactive web credentials resolve only from the in-process memory seam. Do not
        # let provider refs linger in the DSH child environment (defence in depth for
        # hosted, and the local interactive boundary as well).
        refs = getattr(args, "hosted_env_refs", None) or getattr(
            args, "provider_env_refs", HOSTED_ENV_REFS
        )
        for ref in refs:
            env.pop(ref, None)
    if getattr(args, "hosted", False):
        env["RHOBUILDER_HOSTED"] = "1"
    env["RHOBUILDER_ENVIRONMENT"] = environment_of(args)
    return env


# ---------------------------------------------------------------------------------------
# workspace pin and provider declarations


class WorkspaceError(RuntimeError):
    """A workspace store this launcher cannot safely edit."""


@dataclass(frozen=True)
class WorkspaceReport:
    status: str
    detail: str
    changed: bool = False


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _canonical(path: str | Path) -> str:
    return str(Path(path).expanduser().resolve())


def _workspace_store(store: Path) -> dict[str, Any]:
    try:
        data = json.loads(store.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise WorkspaceError(f"{store}: {exc}") from exc
    if not isinstance(data, dict):
        raise WorkspaceError(f"{store}: the store is not a JSON object")
    unit = data.get("unit")
    if (
        not isinstance(unit, dict)
        or unit.get("name") != WORKSPACE_DOMAIN
        or unit.get("version") != WORKSPACE_VERSION
    ):
        raise WorkspaceError(
            f"{store}: not a {WORKSPACE_DOMAIN} version {WORKSPACE_VERSION} store"
        )
    global_state = data.get("global")
    tables = data.get("tables")
    if not isinstance(global_state, dict) or not isinstance(tables, dict):
        raise WorkspaceError(f"{store}: `global` and `tables` are not objects")
    order = global_state.get("workspaceIds")
    workspaces = tables.get("workspaces")
    if not isinstance(order, list) or not isinstance(workspaces, dict):
        raise WorkspaceError(
            f"{store}: `workspaceIds` is not a list or `workspaces` is not an object"
        )
    if len(order) != len(set(order)):
        raise WorkspaceError(f"{store}: `workspaceIds` repeats an id")
    if set(order) != set(workspaces):
        raise WorkspaceError(f"{store}: `workspaceIds` and `workspaces` name different ids")
    for workspace_id, record in workspaces.items():
        if not isinstance(workspace_id, str) or not isinstance(record, dict):
            raise WorkspaceError(f"{store}: a workspace entry is not a record")
        if not isinstance(record.get("path"), str) or not isinstance(record.get("title"), str):
            raise WorkspaceError(f"{store}: workspace {workspace_id} has no path or title")
        if not isinstance(record.get("sessionIds"), list):
            raise WorkspaceError(f"{store}: workspace {workspace_id} has no session list")
    return data


def _write_store(store: Path, data: dict[str, Any]) -> None:
    store.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(dir=store.parent, prefix=".workspace.", suffix=".json")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as stream:
            json.dump(data, stream, indent=2)
            stream.write("\n")
        Path(temporary).chmod(0o600)
        Path(temporary).replace(store)
    finally:
        if Path(temporary).exists():
            Path(temporary).unlink()


def ensure_workspace(
    root: Path, home: Path, *, write: bool, workspace: Path | None = None
) -> WorkspaceReport:
    """Pin the checkout (or `workspace`) without disturbing other workspace records."""
    store = home / "storages" / "workspace.json"
    canonical = _canonical(workspace if workspace is not None else root)
    if write and workspace is not None:
        Path(canonical).mkdir(parents=True, exist_ok=True)
        canonical = _canonical(canonical)
    if not store.is_file():
        if not write:
            return WorkspaceReport("warn", f"{canonical}: no workspace store yet; a launch pins it")
        only_id = str(uuid.uuid4())
        now = _now()
        data: dict[str, Any] = {
            "unit": {"name": WORKSPACE_DOMAIN, "version": WORKSPACE_VERSION},
            "global": {
                "initialized": True,
                "defaultWorkspaceId": only_id,
                "workspaceIds": [only_id],
                "archivedSessionIds": [],
                "pinnedSessionIds": [],
            },
            "tables": {
                "workspaces": {
                    only_id: {
                        "path": canonical,
                        "title": WORKSPACE_TITLE,
                        "sessionIds": [],
                        "createdAt": now,
                        "updatedAt": now,
                    }
                }
            },
        }
        _write_store(store, data)
        return WorkspaceReport("ok", f"{canonical}: pinned", changed=True)

    try:
        data = _workspace_store(store)
    except WorkspaceError as exc:
        if write:
            raise
        return WorkspaceReport("fail", str(exc))

    global_state = data["global"]
    order: list[str] = global_state["workspaceIds"]
    workspaces: dict[str, Any] = data["tables"]["workspaces"]
    workspace_id: str | None = next(
        (key for key, record in workspaces.items() if _canonical(record["path"]) == canonical),
        None,
    )
    detail = f"{canonical}: "
    changed = False
    if workspace_id is None:
        workspace_id = str(uuid.uuid4())
        now = _now()
        workspaces[workspace_id] = {
            "path": canonical,
            "title": WORKSPACE_TITLE,
            "sessionIds": [],
            "createdAt": now,
            "updatedAt": now,
        }
        if workspace is not None:
            order.insert(0, workspace_id)
        else:
            order.append(workspace_id)
        detail += "added workspace"
        changed = True
    else:
        detail += "present"

    if workspace is not None:
        if order[0] != workspace_id:
            order.remove(workspace_id)
            order.insert(0, workspace_id)
            detail += ", moved to first"
            changed = True
        if global_state.get("defaultWorkspaceId") != workspace_id:
            global_state["defaultWorkspaceId"] = workspace_id
            detail += ", opened by default"
            changed = True
    if not global_state.get("initialized"):
        global_state["initialized"] = True
        changed = True
    if global_state.get("defaultWorkspaceId") not in order:
        global_state["defaultWorkspaceId"] = workspace_id
        changed = True

    if changed and write:
        _write_store(store, data)
        return WorkspaceReport("ok", detail, changed=True)
    if changed:
        return WorkspaceReport(
            "warn", f"{detail}; a launch moves it to the first workspace", changed=True
        )
    return WorkspaceReport("ok", detail)


def workspace_path(args: argparse.Namespace) -> Path | None:
    value = getattr(args, "workspace", None) or os.environ.get("RHOBUILDER_WORKSPACE")
    return Path(value).expanduser() if value else None


def wallet_path(args: argparse.Namespace) -> Path:
    """The local deploy wallet: --wallet > RHOBUILDER_WALLET > <workspace>/.ops/wallet."""
    value = getattr(args, "wallet", None) or os.environ.get("RHOBUILDER_WALLET")
    if value:
        return Path(value).expanduser().resolve()
    workspace = workspace_path(args) or ROOT
    return (workspace / ".ops" / "wallet" / "wallet.json").resolve()


def tenant_public() -> dict[str, str]:
    """Public tenant identity supplied by the hosting layer; never a secret."""
    tenant = {
        "address": os.environ.get("RHOBUILDER_TENANT_ADDRESS", "").strip(),
        "network": os.environ.get("RHOBUILDER_TENANT_NETWORK", "").strip(),
        "exploreUrl": os.environ.get("RHOBUILDER_EXPLORE_URL", "").strip(),
    }
    return {key: value for key, value in tenant.items() if value}


def wallet_public(args: argparse.Namespace) -> tuple[bool, str]:
    """Read only the public address fields of the wallet; never the ciphertext."""
    path = wallet_path(args)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False, ""
    if not isinstance(data, dict) or data.get("schema") != "rhobuilder.wallet/v1":
        return False, ""
    address = data.get("address")
    return (isinstance(address, str) and bool(address), address if isinstance(address, str) else "")


def _provider_meta(config: dict[str, Any], slug: str) -> dict[str, Any]:
    providers = config.get("providers", {})
    meta = providers.get(slug) if isinstance(providers, dict) else None
    if not isinstance(meta, dict):
        raise KeyError(f"harness.toml has no [providers.{slug}]")
    return meta


def stored_key_refs(home: Path) -> set[str]:
    """The credential refs DSH has stored, read from `.credentials.yaml`'s `refs` map."""
    path = home / ".credentials.yaml"
    if not path.is_file():
        return set()
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return set()
    refs: set[str] = set()
    in_refs = False
    for line in lines:
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        indent = len(line) - len(line.lstrip())
        if indent == 0:
            in_refs = line.split(":", 1)[0].strip() == "refs"
            continue
        if in_refs and indent == 2:
            name = line.split(":", 1)[0].strip()
            if name:
                refs.add(name)
    return refs


def purge_provider_refs(home: Path, refs: set[str]) -> list[str]:
    """Remove provider refs from the DSH credential file without reading their values.

    Preserves the version, unrelated refs and record entries. Returns the ref names removed.
    """
    path = home / ".credentials.yaml"
    if not path.is_file() or not refs:
        return []
    try:
        lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
    except OSError:
        return []
    out: list[str] = []
    removed: list[str] = []
    in_refs = False
    refs_entries = 0
    index = 0
    while index < len(lines):
        line = lines[index]
        stripped = line.strip()
        indent = len(line) - len(line.lstrip(" "))
        if stripped and not stripped.startswith("#") and indent == 0:
            key = line.split(":", 1)[0].strip()
            in_refs = key == "refs"
            if in_refs:
                refs_section_index = len(out)
            out.append(line)
            index += 1
            continue
        if in_refs and stripped and indent == 2:
            name = line.split(":", 1)[0].strip().strip("\"'")
            if name in refs:
                removed.append(name)
                index += 1
                while index < len(lines):
                    nxt = lines[index]
                    if not nxt.strip() or nxt.lstrip().startswith("#"):
                        index += 1
                        continue
                    next_indent = len(nxt) - len(nxt.lstrip(" "))
                    if next_indent <= 2:
                        break
                    index += 1
                continue
            refs_entries += 1
        out.append(line)
        index += 1
    if not removed:
        return []
    if refs_entries == 0:
        for i in range(len(out) - 1, -1, -1):
            if out[i].split(":", 1)[0].strip() == "refs" and not out[i].startswith((" ", "\t")):
                del out[i]
                break
    temporary = path.with_name(path.name + f".{os.getpid()}.tmp")
    try:
        temporary.write_text("".join(out), encoding="utf-8")
        os.chmod(temporary, 0o600)
        os.replace(temporary, path)
    except OSError:
        try:
            temporary.unlink()
        except OSError:
            pass
        return []
    return sorted(removed)


def dotenv_refs(*paths: Path) -> set[str]:
    """Credential names declared in `.env` files; only names are retained."""
    refs: set[str] = set()
    for path in paths:
        try:
            lines = path.read_text(encoding="utf-8").splitlines()
        except OSError:
            continue
        for line in lines:
            entry = line.strip()
            if not entry or entry.startswith("#"):
                continue
            if entry.startswith("export "):
                entry = entry[7:].lstrip()
            name, sep, _ = entry.partition("=")
            name = name.strip()
            if sep and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name):
                refs.add(name)
    return refs


def key_present(key_env: str, home: Path) -> bool:
    """Whether DSH can resolve a key from env, the credential file or a `.env` fallback."""
    if not key_env:
        return False
    return bool(
        os.environ.get(key_env)
        or key_env in stored_key_refs(home)
        or key_env in dotenv_refs(Path.cwd() / ".env", home / ".env")
    )


def display_path(path: Path) -> str:
    """A home-relative display path; absolute when it is outside the user's home."""
    try:
        return "~/" + str(path.relative_to(Path.home()))
    except ValueError:
        return str(path)


def available_providers(config: dict[str, Any], home: Path | None = None) -> list[str]:
    """Provider slugs whose key is exported or stored, in `harness.toml` order."""
    providers = config.get("providers", {})
    if not isinstance(providers, dict):
        return []
    available: list[str] = []
    for slug, meta in providers.items():
        if not isinstance(meta, dict):
            continue
        key_env = str(meta.get("api_key_env", ""))
        if key_env and (
            key_present(key_env, home) if home is not None else bool(os.environ.get(key_env))
        ):
            available.append(str(slug))
    return available


def default_dsh_home() -> Path:
    """The stable user-level home; survives checkout changes and release extraction."""
    return (Path.home() / ".dsh").resolve()


def legacy_dsh_home() -> Path:
    """The checkout-local store used by earlier rhobuilder releases."""
    return (ROOT / ".dsh-home").resolve()


def home_path(args: argparse.Namespace) -> Path:
    """The resolved DSH home for this launch."""
    raw = getattr(args, "dsh_home", None)
    return Path(raw).expanduser().resolve() if raw else default_dsh_home()


def patch_dir(args: argparse.Namespace) -> Path:
    """Hosted patches live in the per-user home; a shared tree would race and leak paths."""
    if getattr(args, "hosted", False):
        return home_path(args) / "patches"
    return ROOT / ".dsh" / "patches"


def _provider_key_refs(config: dict[str, Any]) -> set[str]:
    """Every credential ref the launcher declares, plus the known built-ins."""
    refs = set(HOSTED_ENV_REFS)
    providers = config.get("providers", {})
    if isinstance(providers, dict):
        for meta in providers.values():
            if not isinstance(meta, dict):
                continue
            ref = str(meta.get("api_key_env", "")).strip()
            if ref:
                refs.add(ref)
    return refs


def _validate_host(value: str) -> str | None:
    host = value.strip()
    if not host:
        return "--host needs a concrete address (for example 127.0.0.1)"
    if host in WILDCARD_HOSTS:
        return "--host must not be a wildcard; bind loopback and use a reverse proxy"
    if any(char.isspace() for char in host) or "/" in host:
        return f"--host is not an address: {host!r}"
    return None


def _validate_public_url(value: str) -> str | None:
    try:
        parsed = urlsplit(value.strip())
    except ValueError:
        return f"--public-url is not a URL: {value!r}"
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return "--public-url needs an http(s) URL"
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        return "--public-url must not carry credentials, a query or a fragment"
    return None


def _validate_trusted_host(value: str) -> str | None:
    host = value.strip()
    if not host or any(char in host for char in "/* \t\r\n") or "://" in host:
        return f"--trusted-host is not a Host authority: {value!r}"
    return None


def validate_web_flags(args: argparse.Namespace) -> list[str]:
    """Validate the hosting flags before DSH sees them."""
    problems: list[str] = []
    host = getattr(args, "host", None)
    if host:
        problem = _validate_host(host)
        if problem:
            problems.append(problem)
    public_url = getattr(args, "public_url", None)
    if public_url:
        problem = _validate_public_url(public_url)
        if problem:
            problems.append(problem)
    for trusted in getattr(args, "trusted_host", None) or []:
        problem = _validate_trusted_host(trusted)
        if problem:
            problems.append(problem)
    cert = getattr(args, "tls_cert", None)
    key = getattr(args, "tls_key", None)
    if bool(cert) != bool(key):
        problems.append("--tls-cert and --tls-key must be passed together")
    for label, raw in (("--tls-cert", cert), ("--tls-key", key)):
        if raw and not Path(raw).expanduser().is_file():
            problems.append(f"{label} is not a file: {raw}")
    return problems


def prepare_hosted(
    args: argparse.Namespace,
    config: dict[str, Any],
    *,
    create: bool,
) -> tuple[list[str], list[str]]:
    """Validate a per-user hosted launch and scrub server-wide provider keys.

    Returns (problems, warnings). Problems block the launch; warnings are printed.
    """
    problems: list[str] = []
    warnings: list[str] = []
    refs = _provider_key_refs(config)
    args.hosted_env_refs = sorted(refs)
    removed = sorted(ref for ref in refs if os.environ.pop(ref, None) is not None)
    args.hosted_scrubbed_refs = removed
    if removed:
        warnings.append(
            "hosted mode ignored server-wide provider keys: " + ", ".join(removed)
        )
    shared_env = sorted(refs & dotenv_refs(ROOT / ".env"))
    if shared_env:
        warnings.append(
            "the shared checkout .env declares provider refs ("
            + ", ".join(shared_env)
            + "); hosted sessions run from the user workspace, but remove it from the "
            "checkout"
        )
    if not getattr(args, "workspace", None):
        problems.append("--hosted requires an explicit --workspace")
    for label, raw in (
        ("--dsh-home", getattr(args, "dsh_home", None)),
        ("--workspace", getattr(args, "workspace", None)),
    ):
        if not raw:
            if label == "--dsh-home":
                problems.append("--hosted requires an explicit --dsh-home")
            continue
        path = Path(raw).expanduser()
        if not path.exists():
            if create:
                try:
                    path.mkdir(parents=True, exist_ok=True, mode=0o700)
                    path.chmod(0o700)
                except OSError as exc:
                    problems.append(f"{label} {path} cannot be created: {exc}")
                    continue
            else:
                warnings.append(f"{label} {path} does not exist yet")
                continue
        try:
            info = path.stat()
        except OSError as exc:
            problems.append(f"{label} {path} cannot be read: {exc}")
            continue
        if hasattr(os, "getuid") and info.st_uid != os.getuid():
            problems.append(
                f"{label} {path} is owned by uid {info.st_uid}, not {os.getuid()}"
            )
        mode = stat.S_IMODE(info.st_mode)
        if mode & 0o077:
            warnings.append(f"{label} {path} is mode {mode:04o}; use 0700")
    if not getattr(args, "public_url", None):
        warnings.append(
            "--hosted without --public-url: the printed launch URL will use the loopback "
            "origin and will not work through a proxy"
        )
    elif not (getattr(args, "trusted_host", None) or []):
        warnings.append(
            "--hosted with --public-url but no --trusted-host: DSH will refuse the "
            "proxy's Host header unless it is loopback or the bind address"
        )
    problems.extend(validate_web_flags(args))
    return problems, warnings


def selected_key_ref(
    args: argparse.Namespace, config: dict[str, Any]
) -> tuple[str | None, str | None]:
    """The selected provider slug and credential ref, if one is implied."""
    if getattr(args, "base_url", None):
        return None, str(args.api_key_env or "RHOBUILDER_DSH_API_KEY")
    slug = getattr(args, "provider", None) or config.get("harness", {}).get("default_provider")
    meta = config.get("providers", {}).get(slug) if slug else None
    if isinstance(meta, dict):
        return str(slug), str(meta.get("api_key_env", "")) or None
    return (str(slug) if slug else None), None


def other_key_homes(
    args: argparse.Namespace, config: dict[str, Any], home: Path
) -> list[Path]:
    """Known homes other than `home` that store the selected provider's key ref."""
    if getattr(args, "hosted", False):
        # A per-user instance must not inspect another user's home or advertise its key.
        return []
    _, ref = selected_key_ref(args, config)
    if not ref:
        return []
    homes: list[Path] = []
    for candidate in (default_dsh_home(), legacy_dsh_home()):
        if candidate == home or candidate in homes:
            continue
        if ref in stored_key_refs(candidate) or ref in dotenv_refs(candidate / ".env"):
            homes.append(candidate)
    return homes


def legacy_key_hint(
    args: argparse.Namespace, config: dict[str, Any], home: Path
) -> str | None:
    """A read-only hint when the selected key lives only in another known home."""
    _, ref = selected_key_ref(args, config)
    others = other_key_homes(args, config, home)
    if not ref or not others:
        return None
    return (
        f"no key for {ref} in {display_path(home)}; a key is stored in "
        f"{display_path(others[0])}. Re-enter it in Studio -> Providers, or relaunch "
        f"with --dsh-home {others[0]}."
    )


def resolve_dsh_home(
    args: argparse.Namespace, config: dict[str, Any]
) -> tuple[Path, str | None]:
    """One authoritative home: --dsh-home > DSH_HOME > ~/.dsh.

    An implicit home falls back to the legacy checkout-local store only when the
    selected provider's ref is there and absent from ~/.dsh. This keeps an existing
    key usable across the default change without copying secrets.
    """
    explicit = getattr(args, "dsh_home", None)
    if explicit:
        return Path(explicit).expanduser().resolve(), None
    env = os.environ.get("DSH_HOME")
    if env:
        return Path(env).expanduser().resolve(), None
    home = default_dsh_home()
    _, ref = selected_key_ref(args, config)
    legacy = legacy_dsh_home()
    if ref and legacy != home:
        legacy_has = ref in stored_key_refs(legacy) or ref in dotenv_refs(legacy / ".env")
        home_has = ref in stored_key_refs(home) or ref in dotenv_refs(home / ".env")
        if legacy_has and not home_has:
            return legacy, (
                f"using the legacy checkout-local DSH home {display_path(legacy)} because "
                f"it stores {ref}; re-enter the key in Studio -> Providers to move it to "
                f"{display_path(home)}"
            )
    return home, None


def key_warning(
    args: argparse.Namespace, config: dict[str, Any], home: Path | None = None
) -> str | None:
    """The one warning a launch owes when no route can serve a request."""
    headless = getattr(args, "mode", "web") == "headless"
    if getattr(args, "base_url", None):
        key_env = args.api_key_env or "RHOBUILDER_DSH_API_KEY"
        meta = None
    else:
        slug = getattr(args, "provider", None)
        if slug is None and getattr(args, "mode", "web") == "headless":
            slug = config.get("harness", {}).get("default_provider")
        meta = config.get("providers", {}).get(slug) if slug else None
        if not isinstance(meta, dict):
            if available_providers(config, home):
                return None
            if headless:
                return (
                    "no provider API key is set; pass --provider and export its key or "
                    "pass --api-key-env for a headless run"
                )
            return (
                "no provider API key is set; the studio will ask for a provider and key on "
                "start (the endpoint is filled in automatically)"
            )
        key_env = args.api_key_env or str(meta["api_key_env"])
    if not headless:
        return (
            "provider keys are entered in the studio and held in process memory only; "
            "the setup dialog will ask for a key on start"
        )
    if not getattr(args, "provider_key_source", None):
        return (
            "headless launches require an explicit --provider-key-source env:NAME, fd:N or "
            "stdin; implicit env/.env/credential-file keys are not used"
        )
    if key_present(key_env, home) if home is not None else bool(os.environ.get(key_env)):
        return None
    if headless:
        return (
            f"{key_env} is not set; export it or pass --api-key-env. "
            "A headless run cannot open the setup dialog."
        )
    return (
        f"{key_env} is not set; the studio will ask for a provider and key on start, or "
        "use Studio -> Providers to connect or replace it"
    )


def _scalar(value: Any) -> str:
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, (int, float)):
        return str(value)
    text = str(value)
    if not text or any(ch in text for ch in ":#[]{}\n\"'&*!|>%@`"):
        return json.dumps(text)
    return text


def _render_mapping(value: dict[str, Any], indent: int) -> list[str]:
    lines: list[str] = []
    pad = " " * indent
    for key, item in value.items():
        if isinstance(item, dict):
            if not item:
                lines.append(f"{pad}{key}: {{}}")
            else:
                lines.append(f"{pad}{key}:")
                lines.extend(_render_mapping(item, indent + 2))
        elif isinstance(item, list):
            if not item:
                lines.append(f"{pad}{key}: []")
            else:
                lines.append(f"{pad}{key}:")
                lines.extend(_render_list(item, indent + 2))
        else:
            lines.append(f"{pad}{key}: {_scalar(item)}")
    return lines


def _render_list(value: list[Any], indent: int) -> list[str]:
    lines: list[str] = []
    pad = " " * indent
    for item in value:
        if isinstance(item, dict):
            rendered = _render_mapping(item, indent + 2)
            if not rendered:
                lines.append(f"{pad}- {{}}")
                continue
            first = rendered[0].lstrip()
            lines.append(f"{pad}- {first}")
            lines.extend(rendered[1:])
        elif isinstance(item, list):
            lines.append(f"{pad}-")
            lines.extend(_render_list(item, indent + 2))
        else:
            lines.append(f"{pad}- {_scalar(item)}")
    return lines


def render_yaml(rows: list[dict[str, Any]]) -> str:
    lines: list[str] = []
    for row in rows:
        rendered = _render_mapping(row, 2)
        if not rendered:
            lines.append("- {}")
            continue
        first = rendered[0].lstrip()
        lines.append(f"- {first}")
        lines.extend(rendered[1:])
    return "\n".join(lines) + "\n"


def _persona(prompt: Path) -> dict[str, Any]:
    return {
        "id": "persona",
        "name": "@deepseek-ai/dsh-persona",
        "config": {"prefix": prompt.read_text(encoding="utf-8").rstrip("\n"), "suffix": ""},
    }


def _role_plugins() -> list[dict[str, Any]]:
    return [
        {
            "id": "agent-instructions",
            "name": "@deepseek-ai/dsh-agent-instructions",
            "config": {"maxBytes": 65536},
        },
        {
            "id": "skill-filesystem",
            "name": "@deepseek-ai/dsh-skill-filesystem",
            "config": {"includeDefaultRoots": True},
        },
        {
            "id": "tool-skill",
            "name": "@deepseek-ai/dsh-tool-skill",
            "config": {"catalogDescriptionMaxLength": 500},
        },
        {"id": "tool-fs", "name": "@deepseek-ai/dsh-tool-fs", "config": {"applyPatch": False}},
        {
            "id": "tool-fs-search",
            "name": "@deepseek-ai/dsh-tool-fs-search",
            "config": {"sampleOverCapGlobResults": False},
        },
        {"id": "tool-bash", "name": "@deepseek-ai/dsh-tool-bash"},
        {
            "id": "tool-todo",
            "name": "@deepseek-ai/dsh-tool-todo",
            "config": {"allowParallelInProgress": True},
        },
    ]


def _base_preset() -> dict[str, Any]:
    """The default rhobuilder persona, available without Agent Teams."""
    prompt = ROOT / "agents" / "deepseek" / "prompts" / "architect.md"
    return {
        "id": "preset-rhobuilder",
        "name": "@deepseek-ai/dsh-agent-preset",
        "config": {
            "id": "rhobuilder",
            "order": 5,
            "plugins": [_persona(prompt), *_role_plugins()],
        },
    }


def _presets(args: argparse.Namespace, config: dict[str, Any]) -> list[dict[str, Any]]:
    roles = config["presets"]
    architect = str(roles["architect"]["id"])
    reviewer = str(roles["reviewer"]["id"])
    prover = str(roles["prover"]["id"])
    rows: list[dict[str, Any]] = []
    for slug in ("architect", "reviewer", "prover"):
        meta = roles[slug]
        prompt = ROOT / "agents" / "deepseek" / str(meta["prompt"])
        plugins = [_persona(prompt), *_role_plugins()]
        if slug == "architect":
            plugins.extend(
                [
                    {
                        "id": "tool-subagent-control",
                        "name": "@deepseek-ai/dsh-tool-subagent-control",
                        "config": {"interrupt": False},
                    },
                    {
                        "id": "tool-subagent",
                        "name": "@deepseek-ai/dsh-tool-subagent",
                        "config": {
                            "provider": "spawn",
                            "toolName": "subagent",
                            "modelSelection": False,
                            "allowedAgentPresets": [reviewer, prover],
                            "maxDepth": 1,
                        },
                    },
                ]
            )
        rows.append(
            {
                "id": f"preset-{meta['id']}",
                "name": "@deepseek-ai/dsh-agent-preset",
                "config": {
                    "id": str(meta["id"]),
                    "order": int(meta["order"]),
                    "plugins": plugins,
                },
            }
        )
    return rows


def _delegation_plugins_by_id(
    ids: list[str], max_depth: int
) -> list[dict[str, Any]]:
    if not ids:
        return []
    return [
        {
            "id": "tool-subagent-control",
            "name": "@deepseek-ai/dsh-tool-subagent-control",
            "config": {"interrupt": False},
        },
        {
            "id": "tool-subagent",
            "name": "@deepseek-ai/dsh-tool-subagent",
            "config": {
                "provider": "spawn",
                "toolName": "subagent",
                "modelSelection": False,
                "allowedAgentPresets": ids,
                "maxDepth": max_depth,
            },
        },
    ]


def _preset_row(
    meta: dict[str, Any],
    preset_id: str,
    order: int,
    plugins: list[dict[str, Any]],
    session: bool = False,
) -> dict[str, Any]:
    return {
        "id": f"preset-{preset_id}",
        "name": "@deepseek-ai/dsh-agent-preset",
        "config": {
            "id": preset_id,
            "order": order,
            "plugins": _session_skill_plugins(plugins) if session else plugins,
        },
    }


def _reviewer_row(config: dict[str, Any], session: bool = False) -> dict[str, Any]:
    meta = config["presets"]["reviewer"]
    prompt = ROOT / "agents" / "deepseek" / str(meta["prompt"])
    plugins = [_persona(prompt), *_role_plugins()]
    return _preset_row(meta, str(meta["id"]), int(meta["order"]), plugins, session)


def _hierarchy_presets(
    args: argparse.Namespace, config: dict[str, Any], session: bool = False
) -> list[dict[str, Any]]:
    """Planner → one lead per group → one specialist per catalog skill."""
    roles = config.get("presets", {})
    groups = config.get("hierarchy", {}).get("groups", {})
    planner = roles.get("planner")
    lead = roles.get("lead")
    specialist = roles.get("specialist")
    reviewer = roles.get("reviewer")
    if not all(isinstance(item, dict) for item in (planner, lead, specialist, reviewer)):
        return []
    catalog = {entry["name"] for entry in _skill_catalog()}
    lead_ids: list[str] = []
    lead_rows: list[dict[str, Any]] = []
    specialist_rows: list[dict[str, Any]] = []
    lead_order = int(lead.get("order", 20))
    specialist_order = int(specialist.get("order", 40))
    for index, (slug, meta) in enumerate(groups.items()):
        if not isinstance(meta, dict):
            continue
        lead_id = f"{lead['id']}-{slug}"
        lead_ids.append(lead_id)
        specialist_ids: list[str] = []
        for skill in meta.get("skills", []):
            name = str(skill)
            if name not in catalog:
                continue
            specialist_id = f"{specialist['id']}-{name.removeprefix('rhobuilder-')}"
            specialist_ids.append(specialist_id)
            prompt = ROOT / "agents" / "deepseek" / str(specialist["prompt"])
            plugins = [_persona(prompt), *_role_plugins()]
            specialist_rows.append(
                _preset_row(
                    specialist,
                    specialist_id,
                    specialist_order + len(specialist_rows),
                    plugins,
                    session,
                )
            )
        prompt = ROOT / "agents" / "deepseek" / str(lead["prompt"])
        plugins = [
            _persona(prompt),
            *_role_plugins(),
            *_delegation_plugins_by_id(specialist_ids, 1),
        ]
        lead_rows.append(
            _preset_row(lead, lead_id, lead_order + index, plugins, session)
        )
    prompt = ROOT / "agents" / "deepseek" / str(planner["prompt"])
    plugins = [
        _persona(prompt),
        *_role_plugins(),
        *_delegation_plugins_by_id([*lead_ids, str(reviewer["id"])], 2),
    ]
    planner_row = _preset_row(
        planner, str(planner["id"]), int(planner.get("order", 1)), plugins, session
    )
    return [planner_row, *lead_rows, *specialist_rows]


def _plugin_row(
    args: argparse.Namespace, rhobuilder: Command, config: dict[str, Any]
) -> dict[str, Any]:
    index = ROOT / "agents" / "deepseek" / "plugin" / "index.js"
    workspace = workspace_path(args)
    return {
        "id": "rhobuilder-tools",
        "name": str(index.resolve()),
        "config": {
            "command": rhobuilder.argv[0],
            "args": rhobuilder.argv[1:],
            "cwd": str(ROOT),
            "timeoutMs": int(config["plugin"]["timeout_ms"]),
            "maxOutputBytes": int(config["plugin"]["max_output_bytes"]),
            "registry": str((ROOT / "registry").resolve()),
            "workspace": str(workspace if workspace else ROOT),
            "dshHome": str(home_path(args)),
            "providerRefs": sorted(
                _provider_key_refs(config)
                | ({getattr(args, "credential_ref")} if getattr(args, "credential_ref", None) else set())
            ),
            "memoryCredentials": True,
            "credentialRef": getattr(args, "credential_ref", None),
            "credentialSocket": getattr(args, "credential_socket", None),
        },
    }


def _skill_catalog() -> list[dict[str, str]]:
    path = ROOT / "skills.toml"
    if not path.is_file():
        return []
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    return [
        {
            "name": str(entry.get("name", "")),
            "description": str(entry.get("description", "")),
            "path": str(entry.get("path", "")),
        }
        for entry in data.get("skill", [])
        if isinstance(entry, dict) and entry.get("name")
    ]


def _http_url(value: Any) -> str:
    text = str(value or "").strip()
    try:
        parsed = urlsplit(text)
    except ValueError:
        return ""
    if (
        parsed.scheme in ("http", "https")
        and parsed.netloc
        and not parsed.username
        and not parsed.password
        and not parsed.query
        and not parsed.fragment
    ):
        return text
    return ""


def _provider_rows(config: dict[str, Any]) -> list[dict[str, Any]]:
    providers: list[dict[str, Any]] = []
    table = config.get("providers", {})
    if not isinstance(table, dict):
        return providers
    for slug, meta in table.items():
        if not isinstance(meta, dict):
            continue
        route = str(meta.get("route", "llm-pi-ai"))
        provider = str(meta.get("provider", slug))
        providers.append(
            {
                "slug": str(slug),
                "label": str(meta.get("label", slug)),
                "route": route,
                "provider": provider,
                "ns": route,
                "path": [] if route == "llm-deepseek" else ["providers", provider],
                "ref": str(meta.get("api_key_env", "")),
                "baseURL": str(meta.get("base_url", "")),
                "api": str(meta.get("api", "openai-completions")),
                "defaultModel": str(meta.get("default_model", "")),
                "models": [str(model) for model in meta.get("models", [])],
                "billingURL": _http_url(meta.get("billing_url")),
                "docsURL": _http_url(meta.get("docs_url")),
            }
        )
    return providers


def _delegation_plugins(config: dict[str, Any], children: list[str]) -> list[dict[str, Any]]:
    ids = [
        str(config["presets"][child]["id"])
        for child in children
        if child in config.get("presets", {})
    ]
    if not ids:
        return []
    return [
        {
            "id": "tool-subagent-control",
            "name": "@deepseek-ai/dsh-tool-subagent-control",
            "config": {"interrupt": False},
        },
        {
            "id": "tool-subagent",
            "name": "@deepseek-ai/dsh-tool-subagent",
            "config": {
                "provider": "spawn",
                "toolName": "subagent",
                "modelSelection": False,
                "allowedAgentPresets": ids,
                "maxDepth": 1,
            },
        },
    ]


def _session_skill_plugins(plugins: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = copy.deepcopy(plugins)
    for plugin in out:
        if plugin.get("id") == "skill-filesystem":
            plugin["config"] = {
                "includeDefaultRoots": False,
                "customSkillDirs": ["__SKILL_ROOT__"],
                "watch": True,
            }
    return out


def _family_preset_rows(
    args: argparse.Namespace,
    config: dict[str, Any],
    family: str,
    session: bool = True,
) -> list[dict[str, Any]]:
    """The preset tree a family needs, optionally with a session-scoped skill root."""
    meta = config.get("studio", {}).get("families", {}).get(family, {})
    if family == "solo":
        base = _base_preset()
        if session:
            base["config"]["plugins"] = _session_skill_plugins(base["config"]["plugins"])
        return [base]
    if family == "team":
        return [*_hierarchy_presets(args, config, session), _reviewer_row(config, session)]
    root = str(meta.get("root", "architect"))
    children = [str(child) for child in meta.get("children", [])]
    rows: list[dict[str, Any]] = []
    for slug in [root, *children]:
        role = config.get("presets", {}).get(slug)
        if not isinstance(role, dict):
            continue
        prompt = ROOT / "agents" / "deepseek" / str(role["prompt"])
        plugins = [_persona(prompt), *_role_plugins()]
        if slug == root:
            plugins.extend(_delegation_plugins(config, children))
        rows.append(
            _preset_row(
                role,
                str(role["id"]),
                int(role["order"]),
                plugins,
                session,
            )
        )
    return rows


def _family_rows(
    args: argparse.Namespace, config: dict[str, Any]
) -> dict[str, Any]:
    families = config.get("studio", {}).get("families", {})
    if not isinstance(families, dict):
        return {}
    return {
        str(slug): {
            "label": str(meta.get("label", slug)),
            "root": str(meta.get("root", "architect")),
            "children": [str(child) for child in meta.get("children", [])],
            "maxDepth": int(meta.get("max_depth", 1)),
            "maxTasks": int(meta.get("max_tasks", 0)),
            "presets": _family_preset_rows(args, config, str(slug), session=True),
        }
        for slug, meta in families.items()
        if isinstance(meta, dict)
    }


def _public_http_url(value: str | None) -> str | None:
    """Return an http(s) URL without embedded credentials, else None."""
    raw = str(value or "").strip()
    if not raw:
        return None
    try:
        parts = urlsplit(raw)
    except ValueError:
        return None
    if parts.scheme not in {"http", "https"} or not parts.netloc:
        return None
    if parts.username or parts.password:
        return None
    return raw


def _hosted_lifecycle(args: argparse.Namespace) -> dict[str, Any]:
    """Public hosted facts for the studio connection/sign-out surfaces."""
    if not getattr(args, "hosted", False):
        return {}
    out: dict[str, Any] = {}
    public_url = _public_http_url(getattr(args, "public_url", None))
    if public_url:
        out["publicUrl"] = public_url
    account_url = _public_http_url(os.environ.get("RHOBUILDER_ACCOUNT_URL"))
    if account_url:
        out["accountUrl"] = account_url
    raw_idle = os.environ.get("RHOBUILDER_IDLE_MINUTES", "").strip()
    if raw_idle:
        try:
            idle = int(raw_idle)
        except ValueError:
            idle = 0
        if idle > 0:
            out["idleMinutes"] = idle
    return out


def _ui_row(
    args: argparse.Namespace, rhobuilder: Command, config: dict[str, Any]
) -> dict[str, Any]:
    ui = ROOT / "agents" / "deepseek" / "ui" / "index.js"
    if not ui.is_file():
        raise FileNotFoundError(f"UI plugin is missing: {ui}")
    import export_skills

    catalog = _skill_catalog()
    packs = export_skills.load_packs(ROOT / "skills.toml")
    profiles = {**packs, "none": []}
    if "full" not in profiles:
        profiles["full"] = [entry["name"] for entry in catalog]
    workspace = workspace_path(args)
    home = home_path(args)
    legacy = other_key_homes(args, config, home)
    wallet = wallet_path(args)
    wallet_configured, wallet_address = wallet_public(args)
    return {
        "id": "rhobuilder-ui",
        "name": str(ui.resolve()),
        "config": {
            "command": rhobuilder.argv[0],
            "args": rhobuilder.argv[1:],
            "cwd": str(ROOT),
            "registry": str((ROOT / "registry").resolve()),
            "workspace": str(workspace) if workspace else str(ROOT),
            "providers": _provider_rows(config),
            "skills": catalog,
            "skillProfiles": profiles,
            "families": _family_rows(args, config),
            "modes": _mode_rows(config),
            "hosted": bool(getattr(args, "hosted", False)),
            "environment": environment_of(args),
            "signIn": "oauth"
            if environment_of(args) == "public"
            else "launch-link",
            **(
                {"publicAccount": os.environ.get("RHOBUILDER_PUBLIC_USER")}
                if environment_of(args) == "public"
                and os.environ.get("RHOBUILDER_PUBLIC_USER")
                else {}
            ),
            **_hosted_lifecycle(args),
            "mcp": args.mode == "web" and not getattr(args, "no_mcp", False),
            "dshHome": display_path(home),
            "dshHomePath": str(home),
            "credentialStore": display_path(home / ".credentials.yaml"),
            "storedKeyRefs": sorted(stored_key_refs(home)),
            "memoryCredentials": getattr(args, "mode", "web") == "web",
            "wallet": {
                "path": display_path(wallet),
                "pathAbsolute": str(wallet),
                "configured": wallet_configured,
                **({"address": wallet_address} if wallet_configured else {}),
            },
            **({"tenant": tenant_public()} if tenant_public() else {}),
            **({"legacyKeyHome": display_path(legacy[0])} if legacy else {}),
            "docsRoot": str((ROOT / "docs" / "book").resolve()),
            "defaults": {
                "family": getattr(args, "preset", None)
                or config.get("studio", {}).get("default_family", "team"),
                "skillProfile": getattr(args, "skills", None)
                or config.get("studio", {}).get("default_skill_profile", "core"),
                "mode": _default_work_mode(args, config),
            },
        },
    }


def _mcp_row(args: argparse.Namespace, config: dict[str, Any]) -> dict[str, Any] | None:
    studio_default = (
        getattr(args, "mode", "web") == "web" and not getattr(args, "no_mcp", False)
    )
    if not (studio_default or getattr(args, "with_mcp", False)):
        return None
    server = ROOT / "agents" / "deepseek" / "mcp" / "dist" / "index.js"
    if not server.is_file():
        server = ROOT / "mcp" / "server.mjs"
    if not server.is_file():
        raise FileNotFoundError(
            "MCP was requested but no server exists (P7); omit --with-mcp"
        )
    node = resolve_node(args)
    if node is None:
        raise FileNotFoundError("MCP was requested but node is not on PATH")
    rhobuilder = resolve_rhobuilder(args)
    if rhobuilder is None:
        raise FileNotFoundError("MCP was requested but no rhobuilder CLI exists")
    return {
        "id": "mcp-rhobuilder",
        "name": "@deepseek-ai/dsh-mcp-client",
        "config": {
            "serverName": "rhobuilder",
            "transport": "stdio",
            "command": str(node),
            "args": [
                str(server.resolve()),
                "--binary",
                *rhobuilder.argv,
            ],
            "cwd": str(ROOT),
            "toolCallTimeoutMs": int(config["mcp"]["tool_call_timeout_ms"]),
            "startupTimeoutMs": int(config["mcp"]["startup_timeout_ms"]),
            "closeTimeoutMs": int(config["mcp"]["close_timeout_ms"]),
            "failOnStartupError": True,
        },
    }


def build_overlay(
    args: argparse.Namespace,
    config: dict[str, Any],
    rhobuilder: Command,
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    inserts: list[dict[str, Any]] = [_plugin_row(args, rhobuilder, config)]
    ui_enabled = args.mode == "web" and not getattr(args, "no_ui", False)
    if ui_enabled:
        inserts.append(_ui_row(args, rhobuilder, config))
    mcp = _mcp_row(args, config)
    if mcp is not None:
        inserts.append(mcp)
    rows.append({"insert": inserts})
    if ui_enabled:
        # The UI supplies both sidebar brand slots; the shipped brand would shadow them.
        rows.append({"id": "ui-brand-official", "disabled": True})

    if args.mode == "web":
        # The studio's setup dialog and Settings -> Models own the provider rows. An
        # overlay config would shadow every later user settings write.
        rows.append({"id": "llm-deepseek-account", "disabled": True})
        rows.append({"id": "agent-default-model", "config": {"provider": "", "model": ""}})
        rows.append({"id": "ui-settings-models", "config": {"credentialOnboarding": False}})
    elif getattr(args, "base_url", None):
        key_env = args.api_key_env or "RHOBUILDER_DSH_API_KEY"
        provider = "rhobuilder-gateway"
        rows.append(
            {
                "id": "llm-pi-ai",
                "config": {
                    "providers": {
                        provider: {
                            "apiKeyEnv": key_env,
                            "api": args.api,
                            "baseURL": args.base_url,
                            "models": [{"id": args.model}],
                        }
                    }
                },
            }
        )
        rows.append({"id": "llm-deepseek", "disabled": True})
        rows.append({"id": "llm-deepseek-account", "disabled": True})
        rows.append(
            {"id": "agent-default-model", "config": {"provider": provider, "model": args.model}}
        )
    else:
        slug = getattr(args, "provider", None) or str(config["harness"]["default_provider"])
        meta = _provider_meta(config, str(slug))
        route = str(meta["route"])
        provider_id = str(meta["provider"])
        key_env = args.api_key_env or str(meta["api_key_env"])
        models = [{"id": args.model}]
        if route == "llm-pi-ai":
            rows.append(
                {
                    "id": "llm-pi-ai",
                    "config": {
                        "providers": {
                            provider_id: {
                                "displayName": str(meta.get("label", slug)),
                                "apiKeyEnv": key_env,
                                "api": str(meta.get("api", "openai-completions")),
                                "baseURL": str(meta.get("base_url", "")),
                                "models": models,
                            }
                        }
                    },
                }
            )
            rows.append({"id": "llm-deepseek", "disabled": True})
        else:
            model: dict[str, Any] = {"apiKeyEnv": key_env, "models": models}
            if args.reasoning_effort:
                model["reasoningEffort"] = args.reasoning_effort
            rows.append({"id": "llm-deepseek", "config": model})
        rows.append({"id": "llm-deepseek-account", "disabled": True})
        rows.append(
            {
                "id": "agent-default-model",
                "config": {"provider": provider_id, "model": args.model},
            }
        )

    base = _base_preset()
    family = getattr(args, "preset", None) or str(
        config.get("studio", {}).get("default_family", "team")
    )
    family_meta = config.get("studio", {}).get("families", {}).get(family, {})
    root = str(family_meta.get("root", "architect"))
    default_preset = (
        "rhobuilder"
        if family == "solo"
        else str(config["presets"].get(root, config["presets"]["architect"])["id"])
    )
    if args.mode == "web":
        presets = [
            base,
            *_presets(args, config),
            *_hierarchy_presets(args, config),
        ]
        rows.append({"id": "agent-preset-registry", "config": {"default": default_preset}})
        rows.append({"insert": presets})
    else:
        presets = _family_preset_rows(args, config, family, session=False)
        rows.append(
            {
                "insert": [
                    {
                        "id": "agent-preset-registry",
                        "name": "@deepseek-ai/dsh-agent-preset-registry",
                        "config": {"default": default_preset},
                    },
                    *presets,
                ]
            }
        )

    families = config.get("studio", {}).get("families", {})
    max_tasks = max(
        [int(meta.get("max_tasks", 0)) for meta in families.values() if isinstance(meta, dict)]
        or [int(config["harness"]["max_tasks"])]
    )
    if args.mode == "web" or family in ("team", "pair"):
        rows.append(
            {
                "id": "agent-team",
                "config": {
                    "maxTasks": max(max_tasks, int(config["harness"]["max_tasks"])),
                    "defaultEnabled": True,
                },
            }
        )
        hierarchy = config.get("hierarchy", {})
        rows.append(
            {
                "id": "subagent",
                "config": {
                    "maxDepth": int(hierarchy.get("max_depth", 2)),
                    "maxActiveSubagents": int(
                        hierarchy.get("max_active_subagents", 64)
                    ),
                },
            }
        )
    return rows


def _skill_selection(args: argparse.Namespace, config: dict[str, Any]) -> list[str] | None:
    if args.skills == "none":
        return []
    if args.skills in (None, "full"):
        return None
    import export_skills

    packs = export_skills.load_packs(ROOT / "skills.toml")
    name = "core" if args.skills == "curated" else str(args.skills)
    names = packs.get(name)
    if names is None:
        return None
    return [*names, "rhobuilder-build"]


def _skill_files(args: argparse.Namespace, config: dict[str, Any]) -> dict[Path, str]:
    import export_skills

    names = _skill_selection(args, config)
    if names == []:
        return {}
    return export_skills.expected(ROOT, ["dsh"], names, source_root=ROOT)


def _skill_hashes(files: dict[Path, str]) -> dict[str, str]:
    return {
        path.parent.name: hashlib.sha256(text.encode("utf-8")).hexdigest()
        for path, text in files.items()
    }


def _rebase_skill_files(files: dict[Path, str], out: Path) -> dict[Path, str]:
    return {out / path.parent.name / path.name: text for path, text in files.items()}


def _export_files_to(files: dict[Path, str], out: Path) -> int:
    out.mkdir(parents=True, exist_ok=True)
    for path, text in files.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    current = _skill_hashes(files)
    expected_names = {path.parent.name for path in files}
    for child in out.iterdir():
        if (
            not child.is_dir()
            or child.name in expected_names
            or not child.name.startswith("rhobuilder-")
        ):
            # Never prune a skill this launcher does not own; the user-level
            # skill root may be shared with other DSH apps.
            continue
        stale = child / "SKILL.md"
        if stale.is_file():
            stale.unlink()
        try:
            child.rmdir()
        except OSError:
            # Supporting files remain; leave the directory and report it as an orphan.
            pass
    manifest = out / ".manifest.json"
    manifest.write_text(
        json.dumps({"schema": "rhobuilder.skills/v1", "skills": current}, indent=2, sort_keys=True)
        + "\n",
        encoding="utf-8",
    )
    return len(files)


def export_skills_for_launch(args: argparse.Namespace, config: dict[str, Any]) -> int:
    files = _skill_files(args, config)
    if not files:
        return 0
    home = home_path(args)
    roots = (
        [home / "skills"]
        if getattr(args, "hosted", False)
        else [ROOT / ".dsh" / "skills", home / "skills"]
    )
    written = 0
    for out in roots:
        written += _export_files_to(_rebase_skill_files(files, out), out)
    return written


def skills_report(args: argparse.Namespace, config: dict[str, Any]) -> tuple[str, str]:
    import export_skills

    try:
        files = _skill_files(args, config)
    except (KeyError, OSError, ValueError) as exc:
        return "fail", str(exc)
    if not files:
        return "ok", "skill export disabled"
    home = home_path(args)
    targets = [(home / "skills", _rebase_skill_files(files, home / "skills"))]
    if not getattr(args, "hosted", False):
        targets.insert(0, (ROOT / ".dsh" / "skills", files))
    missing: list[str] = []
    stale: list[str] = []
    orphans: list[str] = []
    for out, expected in targets:
        if not out.is_dir():
            return "warn", f"{out}: skills are not exported yet; a launch writes them"
        report = export_skills.check_expected(expected, [out])
        missing.extend(report["missing"])
        stale.extend(report["stale"])
        orphans.extend(report["orphans"])
    if missing or stale:
        return "setup", "; ".join((missing + stale)[:5])
    if orphans:
        return "warn", f"orphaned skills: {', '.join(orphans[:5])}"
    return "ok", f"{len(files)} skills in both roots"


# ---------------------------------------------------------------------------------------
# checks


@dataclass
class Check:
    name: str
    status: str
    detail: str
    hint: str | None = None
    required_for: tuple[str, ...] = ()


def _run(
    command: list[str] | Command,
    *,
    env: dict[str, str] | None = None,
    timeout: float = 30,
    stdin: str | None = None,
) -> subprocess.CompletedProcess[str]:
    argv = command.argv if isinstance(command, Command) else command
    return subprocess.run(
        argv,
        env=env,
        input=stdin,
        text=True,
        capture_output=True,
        timeout=timeout,
        check=False,
    )


def _version(text: str) -> str | None:
    for token in text.replace("v", " ").split():
        parts = token.split(".")
        if len(parts) >= 2 and parts[0].isdigit() and parts[1].isdigit():
            return token.strip("(),")
    return None


def _probe_node(args: argparse.Namespace, config: dict[str, Any]) -> Check:
    node = resolve_node(args)
    if node is None:
        return Check("node", "fail", "node not found")
    try:
        proc = _run([str(node), "--version"], timeout=args.timeout)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return Check("node", "fail", str(exc))
    version = proc.stdout.strip().lstrip("v")
    floor = str(config["harness"]["tested_node"])
    dsh_version = str(config["harness"].get("dsh_version", "DSH"))
    try:
        found = tuple(int(part) for part in version.split(".")[:2])
        need = tuple(int(part) for part in floor.split(".")[:2])
    except ValueError:
        return Check("node", "warn", version or "unknown")
    if found < need:
        return Check(
            "node",
            "setup",
            f"{version} is below the DSH {dsh_version} engine floor {floor}",
            f"Install Node {floor}+ (DSH declares engines.node); older Node may start DSH but is unsupported",
        )
    return Check("node", "ok", version)


def _probe_dsh(args: argparse.Namespace, config: dict[str, Any]) -> Check:
    dsh = resolve_dsh(args, config)
    if dsh is None:
        return Check("dsh", "fail", "dsh not found and npx is unavailable")
    if dsh.kind == "npx":
        return Check(
            "dsh",
            "warn",
            f"{dsh} (fetches on first launch)",
            "The first launch needs network access; install DSH locally for an offline setup",
        )
    try:
        proc = _run(dsh.with_args("--version"), timeout=args.timeout)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return Check("dsh", "fail", str(exc))
    if proc.returncode != 0:
        return Check("dsh", "fail", (proc.stderr or proc.stdout).strip()[-200:])
    found = _version(proc.stdout + proc.stderr)
    if found is None:
        return Check("dsh", "warn", f"cannot parse version from {proc.stdout.strip()!r}")
    major_minor = tuple(int(part) for part in found.split("-")[0].split(".")[:2])
    if major_minor != (0, 2):
        return Check("dsh", "warn", f"{found} is outside the tested 0.2 line")
    return Check("dsh", "ok", f"{found} ({dsh})")


def _probe_cli(args: argparse.Namespace) -> Check:
    cli = resolve_rhobuilder(args)
    note = getattr(args, "rhobuilder_note", "")
    if cli is None:
        return Check(
            "rhobuilder",
            "fail",
            note or "no rhobuilder CLI and no cargo",
            "Rebuild with `cargo build --release -p rhobuilder-cli`, or pass a "
            "capable --rhobuilder <binary>.",
        )
    if cli.kind == "cargo":
        return Check(
            "rhobuilder",
            "warn",
            f"{cli} (builds on launch)",
            note
            or "The first launch may clone rcash-sdk and build; install a packaged binary for a faster start",
        )
    try:
        proc = _run(cli.with_args("--json", "version"), timeout=args.timeout)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return Check("rhobuilder", "fail", str(exc))
    if proc.returncode != 0:
        return Check("rhobuilder", "fail", (proc.stderr or proc.stdout).strip()[-200:])
    try:
        document = json.loads(proc.stdout)
    except json.JSONDecodeError:
        return Check("rhobuilder", "fail", "version did not print JSON")
    features = document.get("features")
    if isinstance(features, list):
        missing = REQUIRED_CLI_FEATURES - set(str(item) for item in features)
        if missing:
            return Check(
                "rhobuilder",
                "fail",
                f"{cli} is missing {', '.join(sorted(missing))}",
                "Rebuild with `cargo build --release -p rhobuilder-cli`.",
            )
    else:
        capable, detail = _cli_capable(cli, args)
        if not capable:
            return Check(
                "rhobuilder",
                "fail",
                f"{cli} is stale: {detail}",
                "Rebuild with `cargo build --release -p rhobuilder-cli`.",
            )
    detail = f"{document.get('product', '?')} {document.get('version', '?')}"
    if note:
        return Check("rhobuilder", "warn", detail, note)
    return Check("rhobuilder", "ok", detail)


def _probe_plugin(args: argparse.Namespace, full: bool = True) -> Check:
    plugin = ROOT / "agents" / "deepseek" / "plugin"
    index = plugin / "index.js"
    bridge = plugin / "bridge.js"
    if not index.is_file() or not bridge.is_file():
        return Check("plugin", "fail", "plugin/index.js or bridge.js is missing")
    node = resolve_node(args)
    if node is None:
        return Check("plugin", "fail", "node not found; plugin cannot be checked")
    tests: list[Path] = []
    try:
        for source in (index, bridge):
            proc = _run([str(node), "--check", str(source)], timeout=args.timeout)
            if proc.returncode != 0:
                return Check("plugin", "fail", proc.stderr.strip()[-300:])
        if full:
            tests = sorted((plugin / "test").glob("*.test.mjs"))
            if tests:
                proc = _run(
                    [str(node), "--test", *(str(path) for path in tests)],
                    timeout=max(args.timeout, 90),
                )
                if proc.returncode != 0:
                    return Check("plugin", "fail", proc.stderr.strip()[-300:])
    except (OSError, subprocess.TimeoutExpired) as exc:
        return Check("plugin", "fail", str(exc))
    suffix = f", {len(tests)} node tests" if tests else ""
    return Check("plugin", "ok", f"{index.name}{suffix}")


def _probe_ui(args: argparse.Namespace) -> Check:
    if getattr(args, "no_ui", False):
        return Check("ui", "ok", "disabled by --no-ui")
    ui = ROOT / "agents" / "deepseek" / "ui"
    package = ui / "package.json"
    if not package.is_file():
        return Check("ui", "fail", "agents/deepseek/ui/package.json is missing")
    try:
        manifest = json.loads(package.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return Check("ui", "fail", f"invalid package.json: {exc}")
    if manifest.get("name") != "rhobuilder-dsh-ui":
        return Check("ui", "fail", "UI package name must be rhobuilder-dsh-ui")
    exports = manifest.get("exports", {})
    if not isinstance(exports, dict) or not isinstance(exports.get("./client"), str):
        return Check("ui", "fail", "UI package needs exports['./client']")
    if manifest.get("dsh", {}).get("client", {}).get("platform") != "web":
        return Check("ui", "fail", "UI package needs dsh.client.platform=web")
    node = resolve_node(args)
    if node is None:
        return Check("ui", "fail", "node not found; UI cannot be checked")
    try:
        for source in (ui / "index.js", ui / "client.js"):
            if not source.is_file():
                return Check("ui", "fail", f"{source.name} is missing")
            proc = _run([str(node), "--check", str(source)], timeout=args.timeout)
            if proc.returncode != 0:
                return Check("ui", "fail", proc.stderr.strip()[-300:])
    except (OSError, subprocess.TimeoutExpired) as exc:
        return Check("ui", "fail", str(exc))
    return Check("ui", "ok", f"{manifest['name']} client bundle")


def _probe_templates(args: argparse.Namespace) -> Check:
    templates = ROOT / "templates" / "dapp" / "common"
    if not templates.is_dir():
        return Check("templates", "fail", "templates/dapp/common is missing")
    return Check("templates", "ok", str(templates.relative_to(ROOT)))


def _probe_tool(name: str, missing_status: str, hint: str) -> Check:
    found = shutil.which(name)
    if found is None:
        return Check(name, missing_status, f"{name} not found", hint)
    return Check(name, "ok", found)


def _version_tuple(text: str) -> tuple[int, ...] | None:
    match = re.search(r"(\d+)\.(\d+)(?:\.(\d+))?", text)
    if not match:
        return None
    return tuple(int(part) for part in match.groups(default="0"))


def _probe_python(args: argparse.Namespace) -> Check:
    python = os.environ.get("RHOBUILDER_PYTHON") or shutil.which("python3")
    if not python:
        return Check("python", "fail", "python3 not found")
    try:
        proc = _run([python, "--version"], timeout=args.timeout)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return Check("python", "fail", str(exc))
    text = (proc.stdout or proc.stderr).strip()
    found = _version_tuple(text)
    if found is None:
        return Check("python", "warn", text or "unknown version")
    if found[:2] < (3, 11):
        return Check(
            "python",
            "setup",
            f"{text} is below the launcher floor 3.11",
            "Install Python 3.11+ (the launcher uses tomllib)",
        )
    return Check("python", "ok", text)


def _probe_lean(args: argparse.Namespace, config: dict[str, Any]) -> Check:
    lean = which("lean")
    if lean is None:
        return Check(
            "lean",
            "not_run",
            "lean not found",
            LEAN_HINT,
            ("sysdev", "end-to-end"),
        )
    try:
        proc = _run([str(lean), "--version"], timeout=args.timeout)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return Check(
            "lean", "not_run", str(exc), LEAN_HINT, ("sysdev", "end-to-end")
        )
    text = (proc.stdout or proc.stderr).strip()
    found = _version_tuple(text)
    floor = str(config.get("harness", {}).get("lean_floor", "4.12.0"))
    need = _version_tuple(floor) or (4, 12, 0)
    if found is None:
        return Check(
            "lean", "warn", text or "unknown version", None, ("sysdev", "end-to-end")
        )
    if found[:2] < need[:2]:
        return Check(
            "lean",
            "setup",
            f"{text} is below the required Lean {floor}",
            LEAN_HINT,
            ("sysdev", "end-to-end"),
        )
    return Check("lean", "ok", text, None, ("sysdev", "end-to-end"))


def _probe_lake(args: argparse.Namespace) -> Check:
    lake = which("lake")
    if lake is None:
        return Check(
            "lake",
            "not_run",
            "lake not found",
            f"{LEAN_HINT} (lake ships with the Lean toolchain)",
            ("sysdev", "end-to-end"),
        )
    try:
        proc = _run([str(lake), "--version"], timeout=args.timeout)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return Check(
            "lake", "not_run", str(exc), LEAN_HINT, ("sysdev", "end-to-end")
        )
    if proc.returncode != 0:
        return Check(
            "lake",
            "not_run",
            (proc.stderr or proc.stdout).strip()[-200:] or "lake --version failed",
            f"{LEAN_HINT} (lake ships with the Lean toolchain)",
            ("sysdev", "end-to-end"),
        )
    return Check("lake", "ok", str(lake), None, ("sysdev", "end-to-end"))


def _probe_docker(args: argparse.Namespace) -> Check:
    docker = which("docker")
    if docker is None:
        return Check(
            "docker", "not_run", "docker not found", DOCKER_HINT, ("sysdev", "end-to-end")
        )
    try:
        proc = _run(
            [str(docker), "version", "--format", "{{.Server.Version}}"],
            timeout=min(args.timeout, 15),
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return Check(
            "docker", "not_run", str(exc), DOCKER_HINT, ("sysdev", "end-to-end")
        )
    version = proc.stdout.strip()
    if proc.returncode != 0 or not version:
        detail = (proc.stderr or proc.stdout).strip()[-200:] or "Docker daemon is not running"
        return Check("docker", "not_run", detail, DOCKER_HINT, ("sysdev", "end-to-end"))
    return Check("docker", "ok", version, None, ("sysdev", "end-to-end"))


def _probe_rholo() -> Check:
    value = os.environ.get("RHOLO_DIR")
    if not value:
        return Check(
            "rholo",
            "warn",
            "RHOLO_DIR is not set",
            "Optional: export RHOLO_DIR=/path/to/rholo-fixed to run the node parse check",
        )
    path = Path(value).expanduser()
    if not path.is_dir() or not (path / "rholang").exists():
        return Check(
            "rholo",
            "warn",
            f"RHOLO_DIR={path} has no rholang entry",
            "Optional: point RHOLO_DIR at a rholo checkout containing `rholang`",
        )
    return Check("rholo", "ok", str(path))


def _probe_docs() -> Check:
    index = ROOT / "docs" / "book" / "index.html"
    if index.is_file():
        return Check("docs", "ok", str(index.relative_to(ROOT)))
    return Check(
        "docs",
        "warn",
        "docs/book/index.html is missing",
        "Run `make docs` (requires mdBook); a release tarball ships the built manual",
    )


def _probe_devnet(args: argparse.Namespace) -> Check:
    node = os.environ.get("RHOBUILDER_NODE", devnet.DEFAULT_NODE).rstrip("/")
    container = os.environ.get("RHOBUILDER_CONTAINER", devnet.DEFAULT_CONTAINER)
    value = devnet.status(container, node)
    node_status = value.get("node", {})
    if not node_status.get("reachable"):
        return Check(
            "devnet",
            "not_run",
            f"{node} is unreachable: {node_status.get('error', 'unknown error')}",
            value.get("nextCommand")
            or "Start or recover the local devnet; the dashboard will show not_run until it is healthy",
            ("sysdev", "end-to-end"),
        )
    if not node_status.get("healthy"):
        return Check(
            "devnet",
            "not_run",
            f"{node} is {node_status.get('degraded', 'unknown')}; deploys are not healthy",
            value.get("nextCommand")
            or "Restart the devnet or wait for the resource latch to clear",
            ("sysdev", "end-to-end"),
        )
    detail = f"{node} normal at block {node_status.get('latestBlockNumber', '?')}"
    if not value.get("container", {}).get("exists"):
        detail += "; the local container is missing (remote node?)"
    return Check(
        "devnet", "ok", detail, value.get("nextCommand"), ("sysdev", "end-to-end")
    )


def _probe_registry(args: argparse.Namespace) -> Check:
    registry = ROOT / "registry" / "primitives.json"
    if not registry.is_file():
        return Check(
            "registry",
            "fail",
            "registry/primitives.json is missing",
            "Use a complete release tarball or run from the repository root",
        )
    try:
        document = json.loads(registry.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return Check("registry", "fail", f"invalid JSON: {exc}")
    primitives = document.get("primitives", [])
    return Check(
        "registry",
        "ok",
        f"{len(primitives)} primitive declaration(s) present",
        "This is a presence check only; run `make registry-check` for pins, identity and graph validation",
    )


def _probe_mcp(args: argparse.Namespace, config: dict[str, Any]) -> Check | None:
    try:
        row = _mcp_row(args, config)
    except FileNotFoundError as exc:
        return Check("mcp", "fail", str(exc))
    if row is None:
        return None
    node = resolve_node(args)
    server = row["config"]["args"][0]
    requests = [
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-11-25",
                "capabilities": {},
                "clientInfo": {"name": "rhobuilder-check", "version": "0.1.0"},
            },
        },
        {"jsonrpc": "2.0", "method": "notifications/initialized"},
        {"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
    ]
    payload = "\n".join(json.dumps(request) for request in requests) + "\n"
    try:
        proc = _run(
            [str(node), server, "--binary", *(row["config"]["args"][2:])],
            timeout=max(args.timeout, 20),
            stdin=payload,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return Check("mcp", "fail", f"startup failed: {exc}")
    tools = 0
    for line in proc.stdout.splitlines():
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            continue
        if message.get("id") == 2:
            tools = len(message.get("result", {}).get("tools", []))
    if tools == 0:
        return Check("mcp", "fail", "no tools/list answer (the server is not speaking MCP)")
    return Check("mcp", "ok", f"{tools} tools")


def _probe_providers(
    config: dict[str, Any], home: Path | None = None, memory_only: bool = False
) -> Check:
    providers = config.get("providers", {})
    if not isinstance(providers, dict) or not providers:
        return Check("providers", "warn", "no [providers.*] table in harness.toml")
    if memory_only:
        return Check(
            "providers",
            "warn",
            f"{len(providers)} declared; interactive keys are held in process memory only",
            "Enter the key in the studio setup dialog; it is cleared on restart, lock, or leaving the studio",
        )
    available = available_providers(config, home)
    if available:
        return Check(
            "providers",
            "ok",
            f"{len(providers)} declared; configured: {', '.join(available)}",
        )
    return Check(
        "providers",
        "warn",
        f"{len(providers)} declared; no key yet (the studio will ask)",
        "Choose a provider and save its key in the studio setup dialog or Studio -> Providers",
    )


def _probe_key(
    args: argparse.Namespace,
    config: dict[str, Any] | None = None,
    home: Path | None = None,
) -> Check:
    if getattr(args, "base_url", None):
        key_env = args.api_key_env or "RHOBUILDER_DSH_API_KEY"
        provider_hint = "the gateway needs it for chat"
    else:
        key_env = args.api_key_env
        provider_hint = "chat will not answer"
        if config is not None:
            slug = getattr(args, "provider", None) or config.get("harness", {}).get(
                "default_provider"
            )
            try:
                meta = _provider_meta(config, str(slug))
            except KeyError:
                meta = None
            if isinstance(meta, dict):
                key_env = key_env or str(meta["api_key_env"])
        key_env = key_env or "DEEPSEEK_API_KEY"
    if getattr(args, "mode", "web") == "web":
        return Check(
            "api-key",
            "warn",
            f"{key_env} is not loaded; the studio setup dialog will ask",
            "Provider keys are held in process memory only for an interactive studio; enter one in Studio -> Providers",
        )
    source = getattr(args, "provider_key_source", None)
    if not source:
        return Check(
            "api-key",
            "setup",
            f"{key_env} needs an explicit launch source",
            "Use --provider-key-source env:NAME, fd:N or stdin; implicit env/.env/credential-file keys are refused",
        )
    if source.startswith("env:"):
        name = source[4:].strip()
        if not name or not os.environ.get(name):
            return Check(
                "api-key",
                "setup",
                f"{name or 'the selected variable'} is not set for --provider-key-source",
                "Export the named key for this command or use --provider-key-source fd:N/stdin",
            )
        return Check("api-key", "ok", f"{name} will be read once at launch")
    return Check("api-key", "ok", f"provider key will be read at launch from {source}")


def _probe_wallet(args: argparse.Namespace) -> Check:
    configured, _address = wallet_public(args)
    if configured:
        return Check("wallet-key", "ok", "deploy wallet configured; unlock in the studio")
    return Check(
        "wallet-key",
        "warn",
        "no deploy wallet yet; the studio setup dialog will ask",
        "Create or import a wallet in the studio setup dialog; it is stored locally and encrypted",
    )


def run_checks(args: argparse.Namespace, config: dict[str, Any]) -> list[Check]:
    home = home_path(args)
    checks = [
        _probe_node(args, config),
        _probe_dsh(args, config),
        _probe_cli(args),
        _probe_plugin(args),
        _probe_ui(args),
    ]
    status, detail = skills_report(args, config)
    checks.append(Check("skills", status, detail, "A launch exports the curated skills"))
    checks.append(_probe_registry(args))
    checks.append(_probe_templates(args))
    checks.append(_probe_providers(config, home, getattr(args, "mode", "web") == "web"))
    checks.append(
        _probe_tool(
            "cargo",
            "warn",
            "Source builds are unavailable; use the packaged binary",
        )
    )
    checks.append(_probe_python(args))
    checks.append(_probe_lean(args, config))
    checks.append(_probe_lake(args))
    checks.append(_probe_docker(args))
    checks.append(_probe_devnet(args))
    checks.append(_probe_rholo())
    checks.append(_probe_tool("mdbook", "warn", "Install mdBook to build the docs"))
    checks.append(_probe_docs())
    mcp = _probe_mcp(args, config)
    if mcp is not None:
        checks.append(mcp)
    checks.append(_probe_key(args, config, home))
    checks.append(_probe_wallet(args))
    return checks


def _mode_rows(config: dict[str, Any]) -> dict[str, Any]:
    modes = config.get("modes", {})
    if not isinstance(modes, dict):
        return {}
    rows: dict[str, Any] = {}
    for slug, meta in modes.items():
        if not isinstance(meta, dict):
            continue
        instructions = ""
        relative = meta.get("instructions")
        if relative:
            path = ROOT / "agents" / "deepseek" / str(relative)
            if path.is_file():
                instructions = path.read_text(encoding="utf-8")
        rows[str(slug)] = {
            "label": str(meta.get("label", slug)),
            "summary": str(meta.get("summary", "")),
            "order": int(meta.get("order", 0)),
            "family": str(meta.get("family", "solo")),
            "skillProfile": str(meta.get("skill_profile", "core")),
            "template": str(meta.get("template", "full")),
            "demo": bool(meta.get("demo", False)),
            "requires": [str(name) for name in meta.get("requires", [])],
            "recommends": [str(name) for name in meta.get("recommends", [])],
            "instructions": instructions,
        }
    return dict(sorted(rows.items(), key=lambda item: item[1]["order"]))


# Runtime and operator tools that change what a mode can *do*, not whether it can be
# selected. Missing entries surface as warnings and their dependent checks report not_run.
WARN_ONLY_CHECKS = frozenset(
    {"lean", "lake", "docker", "devnet", "rholo", "mdbook", "docs", "cargo"}
)


def _mode_states(
    config: dict[str, Any], checks: list[Check]
) -> dict[str, dict[str, Any]]:
    by_name = {check.name: check for check in checks}
    states: dict[str, dict[str, Any]] = {}
    for slug, meta in _mode_rows(config).items():
        missing = [
            name
            for name in meta["requires"]
            if name not in by_name or by_name[name].status in ("fail", "setup", "not_run")
        ]
        hints: list[str] = []
        warnings: list[dict[str, Any]] = []
        for name in missing:
            check = by_name.get(name)
            if check and check.hint and check.hint not in hints:
                hints.append(check.hint)
            warnings.append(
                {
                    "name": name,
                    "status": check.status if check else "setup",
                    "detail": check.detail if check else "the check did not run",
                    "hint": (check.hint or "") if check else "",
                    "effect": "not_run" if name in WARN_ONLY_CHECKS else "blocked",
                }
            )
        ready = not missing
        states[slug] = {
            "label": meta["label"],
            "summary": meta["summary"],
            # Modes are always selectable. `available` remains a compatibility alias.
            "selectable": True,
            "available": True,
            "ready": ready,
            "degraded": not ready,
            "missing": missing,
            "warnings": warnings,
            "requires": meta["requires"],
            "recommends": meta["recommends"],
            "family": meta["family"],
            "skillProfile": meta["skillProfile"],
            "template": meta["template"],
            "demo": meta["demo"],
            "hint": " | ".join(hints),
        }
    return states


def _mode_notice(
    states: dict[str, dict[str, Any]], selected: str | None = None
) -> str:
    if not selected or selected not in states:
        return ""
    state = states[selected]
    names = [str(warning["name"]) for warning in state.get("warnings", [])]
    if not names:
        return f"{state['label']} selected."
    return (
        f"{state['label']} selected. Warnings: {', '.join(names)}. "
        "Checks that cannot run will report not_run."
    )


def _default_work_mode(
    args: argparse.Namespace, config: dict[str, Any]
) -> str:
    return str(
        getattr(args, "work_mode", None)
        or config.get("studio", {}).get("default_work_mode", "end-to-end")
    )


def _launch_argv(
    args: argparse.Namespace, dsh: Command, patch: Path, task: str | None
) -> list[str]:
    argv = [*dsh.argv, "--profile", args.mode, "--patch", str(patch)]
    if args.mode == "web":
        if getattr(args, "host", None):
            argv.extend(["--host", str(args.host)])
        if getattr(args, "port", None) is not None:
            argv.extend(["--port", str(args.port)])
        if getattr(args, "public_url", None):
            argv.extend(["--public-url", str(args.public_url)])
        for trusted in getattr(args, "trusted_host", None) or []:
            argv.extend(["--trusted-host", str(trusted)])
        if getattr(args, "tls_cert", None):
            argv.extend(["--tls-cert", str(args.tls_cert)])
        if getattr(args, "tls_key", None):
            argv.extend(["--tls-key", str(args.tls_key)])
        if getattr(args, "no_open", False):
            argv.append("--no-open")
    if task:
        argv.append(task)
    return argv


def _ensure_docs(args: argparse.Namespace) -> None:
    if getattr(args, "no_docs_build", False):
        return
    if getattr(args, "mode", "web") != "web" or getattr(args, "no_ui", False):
        return
    index = ROOT / "docs" / "book" / "index.html"
    sources = [ROOT / "book.toml", *(ROOT / "docs" / "src").rglob("*")]
    try:
        newest = max(path.stat().st_mtime for path in sources if path.is_file())
    except (OSError, ValueError):
        newest = 0
    if index.is_file() and index.stat().st_mtime >= newest:
        return
    mdbook = which("mdbook")
    if mdbook is None:
        print(
            "launch_dsh: docs/book is missing or stale and mdbook is not installed; "
            "the Docs button will show a build hint (run `make docs`)",
            file=sys.stderr,
        )
        return
    try:
        proc = subprocess.run(
            [str(mdbook), "build"],
            cwd=ROOT,
            text=True,
            capture_output=True,
            timeout=120,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        print(f"launch_dsh: docs build did not run: {exc}", file=sys.stderr)
        return
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip()[-300:]
        print(f"launch_dsh: docs build failed; the Docs fallback stays active: {detail}", file=sys.stderr)


def _provider_key_ref_for_source(
    args: argparse.Namespace, config: dict[str, Any]
) -> str | None:
    if getattr(args, "base_url", None):
        return str(args.api_key_env or "RHOBUILDER_DSH_API_KEY")
    _, ref = selected_key_ref(args, config)
    return ref


def start_credential_socket(secret: str) -> dict[str, Any]:
    """Serve one secret over a private Unix socket until the DSH plugin connects."""
    directory = tempfile.mkdtemp(prefix="rhobuilder-cred-")
    os.chmod(directory, 0o700)
    path = os.path.join(directory, "credential.sock")
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server.bind(path)
    os.chmod(path, 0o600)
    server.listen(1)
    server.settimeout(120)

    def serve() -> None:
        try:
            connection, _ = server.accept()
            try:
                connection.sendall((secret + "\n").encode("utf-8"))
            finally:
                connection.close()
        except OSError:
            pass
        finally:
            try:
                server.close()
            except OSError:
                pass
            shutil.rmtree(directory, ignore_errors=True)

    thread = threading.Thread(target=serve, daemon=True)
    thread.start()
    return {"path": path, "thread": thread, "directory": directory, "server": server}


def close_credential_channel(channel: dict[str, Any] | None) -> None:
    if not channel:
        return
    try:
        channel["server"].close()
    except OSError:
        pass
    shutil.rmtree(channel["directory"], ignore_errors=True)


APPROVAL_FIELDS = (
    "Change ID",
    "Risk class",
    "KS invariants",
    "Rollout flag",
    "Evidence",
    "Rollback",
    "Residual risk",
    "Owners and roles",
    "Security approval",
    "Release approval",
    "Review date",
    "Expiry",
)


def validate_provider_key_approval(path_value: str | None) -> str | None:
    if not path_value:
        return "hosted provider-key sources require --provider-key-approval <record>"
    path = Path(path_value).expanduser()
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as exc:
        return f"cannot read provider-key approval record: {exc}"
    missing = [field for field in APPROVAL_FIELDS if f"{field}:" not in text]
    if missing:
        return "provider-key approval record is missing: " + ", ".join(missing)
    if "Credential-affecting" not in text and "Invariant-weakening" not in text:
        return "provider-key approval record needs a credential-affecting or invariant-weakening risk class"
    return None


def prepare_provider_key_source(
    args: argparse.Namespace, config: dict[str, Any]
) -> tuple[str | None, dict[str, Any] | None, str | None]:
    """Read an explicitly requested launch-time provider key into a one-shot socket.

    Returns (ref, channel, error). The secret is never placed in argv, environment or files.
    """
    source = getattr(args, "provider_key_source", None)
    if not source:
        if getattr(args, "mode", "web") == "headless":
            return None, None, "--headless requires --provider-key-source env:NAME|fd:N|stdin"
        return None, None, None
    ref = _provider_key_ref_for_source(args, config)
    if not ref:
        return None, None, "no provider key ref is configured for this launch"
    secret = ""
    try:
        if source.startswith("env:"):
            name = source[4:].strip()
            if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name):
                return None, None, "--provider-key-source env:NAME needs a valid environment name"
            secret = os.environ.get(name, "")
            os.environ.pop(name, None)
        elif source.startswith("fd:"):
            try:
                fd = int(source[3:])
            except ValueError:
                return None, None, "--provider-key-source fd:N needs an integer descriptor"
            if fd < 0:
                return None, None, "--provider-key-source fd:N needs a non-negative descriptor"
            chunks: list[bytes] = []
            total = 0
            try:
                while total <= 65_536:
                    chunk = os.read(fd, 4096)
                    if not chunk:
                        break
                    chunks.append(chunk)
                    total += len(chunk)
                secret = b"".join(chunks).decode("utf-8", "replace")
            finally:
                try:
                    os.close(fd)
                except OSError:
                    pass
                for chunk in chunks:
                    # Python bytes are immutable; drop references promptly.
                    pass
        elif source == "stdin":
            secret = sys.stdin.readline(65_537)
        else:
            return None, None, "--provider-key-source must be env:NAME, fd:N or stdin"
    except OSError as exc:
        return None, None, f"cannot read provider key source: {exc}"
    secret = secret.strip("\r\n")
    if not secret:
        return None, None, "provider key source returned an empty value"
    if len(secret) > 65_536:
        return None, None, "provider key source value is too large"
    if getattr(args, "hosted", False) or environment_of(args) != "local":
        approval_error = validate_provider_key_approval(
            getattr(args, "provider_key_approval", None)
        )
        if approval_error:
            return None, None, approval_error
    channel = start_credential_socket(secret)
    args.credential_ref = ref
    args.credential_socket = channel["path"]
    return ref, channel, None


def _launch(args: argparse.Namespace, config: dict[str, Any]) -> int:
    path_error = explicit_path_error(args)
    if path_error:
        print(f"launch_dsh: {path_error}", file=sys.stderr)
        return 1
    dsh = resolve_dsh(args, config)
    if dsh is None:
        print("launch_dsh: dsh not found and npx is unavailable", file=sys.stderr)
        return 1
    rhobuilder = resolve_rhobuilder(args)
    if rhobuilder is None:
        print("launch_dsh: no rhobuilder CLI and no cargo", file=sys.stderr)
        return 1
    node_check = _probe_node(args, config)
    if node_check.status == "fail":
        print(f"launch_dsh: {node_check.detail}", file=sys.stderr)
        return 1
    if node_check.status == "setup":
        print(
            f"launch_dsh: {node_check.detail}; {node_check.hint}",
            file=sys.stderr,
        )
    plugin_check = _probe_plugin(args, full=False)
    if plugin_check.status == "fail":
        print(f"launch_dsh: plugin: {plugin_check.detail}", file=sys.stderr)
        return 1
    mcp_check = _probe_mcp_binary(args, config)
    if mcp_check is not None and mcp_check.status == "fail":
        print(f"launch_dsh: mcp: {mcp_check.detail}", file=sys.stderr)
        return 1

    home = home_path(args)
    target = workspace_path(args)
    try:
        workspace = ensure_workspace(ROOT, home, write=True, workspace=target)
        if target is not None:
            ensure_workspace(ROOT, home, write=True)
    except WorkspaceError as exc:
        print(f"launch_dsh: cannot pin the workspace: {exc}", file=sys.stderr)
        return 1
    note = getattr(args, "dsh_home_note", None)
    if note:
        print(f"launch_dsh: {note}", file=sys.stderr)
    hint = legacy_key_hint(args, config, home)
    warning = key_warning(args, config, home)
    if hint:
        print(f"launch_dsh: {hint}", file=sys.stderr)
    elif warning:
        print(f"launch_dsh: {warning}", file=sys.stderr)
    if workspace.changed:
        print(f"launch_dsh: {workspace.detail}")
    _ensure_docs(args)
    credential_channel: dict[str, Any] | None = None
    if not getattr(args, "dry_run", False):
        _, credential_channel, source_error = prepare_provider_key_source(args, config)
        if source_error:
            close_credential_channel(credential_channel)
            print(f"launch_dsh: {source_error}", file=sys.stderr)
            return 2

    try:
        overlay = build_overlay(args, config, rhobuilder)
    except FileNotFoundError as exc:
        print(f"launch_dsh: {exc}", file=sys.stderr)
        return 1
    except KeyError as exc:
        print(
            f"launch_dsh: {CONFIG_PATH} is missing the {exc} table; add it or restore "
            "the shipped harness.toml",
            file=sys.stderr,
        )
        return 1

    written = export_skills_for_launch(args, config)
    patches = patch_dir(args)
    patches.mkdir(parents=True, exist_ok=True)
    patch = patches / f"rhobuilder-{args.mode}.yml"
    patch.write_text(render_yaml(overlay), encoding="utf-8")
    env = child_env(args, args.mode)
    argv = _launch_argv(args, dsh, patch, " ".join(args.task) if args.task else None)
    if args.dry_run:
        print(render_yaml(overlay), end="")
        print(f"# argv: {argv}", file=sys.stderr)
        print(f"# skills: {written}", file=sys.stderr)
        return 0
    if args.mode == "web":
        refs = set(getattr(args, "provider_env_refs", []))
        removed = purge_provider_refs(home, refs)
        if removed:
            print(
                "launch_dsh: removed legacy provider keys from the DSH credential file ("
                + ", ".join(removed)
                + "); rotate them at the provider and re-enter the new key in the studio",
                file=sys.stderr,
            )
        env_refs = sorted(refs & dotenv_refs(Path.cwd() / ".env", home / ".env"))
        if env_refs:
            print(
                "launch_dsh: interactive studio ignores provider keys in .env ("
                + ", ".join(env_refs)
                + "); remove them from .env and rotate if they were exposed",
                file=sys.stderr,
            )
    # A hosted instance runs from its own workspace so DSH's project `.env` fallback can
    # never pick up a key from the shared checkout.
    cwd = (
        Path(str(args.workspace)).expanduser().resolve()
        if getattr(args, "hosted", False)
        else None
    )
    try:
        proc = subprocess.run(argv, env=env, cwd=cwd, check=False)
    except OSError as exc:
        print(f"launch_dsh: {exc}", file=sys.stderr)
        return 1
    finally:
        if credential_channel is not None:
            credential_channel["thread"].join(timeout=2)
            close_credential_channel(credential_channel)
    return proc.returncode


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument(
        "mode",
        nargs="?",
        choices=[*MODES, "check"],
        default=None,
        help=argparse.SUPPRESS,
    )
    p.add_argument("task", nargs="*", help="headless task text")
    p.add_argument("--root", type=Path, default=ROOT, help="checkout root (default: repo)")
    p.add_argument("--rhobuilder", help="rhobuilder binary path")
    p.add_argument("--node", help="node binary path")
    p.add_argument("--dsh", help="dsh binary/command")
    p.add_argument("--no-npx", action="store_true", help="do not fall back to npx")
    p.add_argument(
        "--dsh-home",
        default=None,
        help="DSH home (default: $DSH_HOME, else ~/.dsh; legacy .dsh-home is detected)",
    )
    p.add_argument("--workspace", default=None, help="workspace to open; created when absent")
    p.add_argument(
        "--wallet",
        default=None,
        help=(
            "deploy wallet path (default: $RHOBUILDER_WALLET or "
            "<workspace>/.ops/wallet/wallet.json)"
        ),
    )
    p.add_argument("--provider", default=None, help="provider slug for a headless run")
    p.add_argument("--model", default=None)
    p.add_argument("--base-url", default=None)
    p.add_argument(
        "--api",
        choices=["openai-completions", "openai-responses", "anthropic-messages"],
        default="openai-completions",
    )
    p.add_argument("--api-key-env", default=None)
    p.add_argument(
        "--provider-key-source",
        default=os.environ.get("RHOBUILDER_PROVIDER_KEY_SOURCE") or None,
        help=(
            "explicit launch-time provider key source for headless or policy-gated hosted "
            "launches: env:NAME, fd:N or stdin (never argv/env in the DSH child)"
        ),
    )
    p.add_argument(
        "--provider-key-approval",
        default=os.environ.get("RHOBUILDER_PROVIDER_KEY_APPROVAL") or None,
        help="changes/security record approving a hosted persistent provider-key source",
    )
    p.add_argument("--reasoning-effort", choices=["off", "low", "high", "max"], default=None)
    p.add_argument(
        "--skills",
        choices=["core", "formal", "review", "full", "vibe", "sysdev", "curated", "none"],
        default=None,
    )
    p.add_argument("--preset", choices=["team", "pair", "solo"], default=None)
    p.add_argument(
        "--work-mode",
        choices=list(WORK_MODES),
        default=None,
        help="default session mode (the studio remembers the last one)",
    )
    p.add_argument("--headless", action="store_true", help="one-shot automation lane")
    p.add_argument("--web", action="store_true", help=argparse.SUPPRESS)
    p.add_argument("--study", default=None, help=argparse.SUPPRESS)
    p.add_argument(
        "--permission-mode",
        choices=["workspace-write", "read-only"],
        default="workspace-write",
    )
    p.add_argument("--with-mcp", action="store_true", help="mount MCP in a headless run")
    p.add_argument("--no-mcp", action="store_true", help="do not mount MCP in the studio")
    p.add_argument("--no-ui", action="store_true", help="do not mount the rhobuilder web UI")
    p.add_argument(
        "--no-docs-build",
        action="store_true",
        help="do not build the mdBook manual at web launch",
    )
    p.add_argument(
        "--host",
        default=None,
        help="web bind address (default: DSH 127.0.0.1; wildcards are refused)",
    )
    p.add_argument("--port", type=int, default=None, help="web UI port (default: DSH 3080)")
    p.add_argument(
        "--public-url",
        default=None,
        help="externally visible base URL for a proxied launch",
    )
    p.add_argument(
        "--trusted-host",
        action="append",
        default=None,
        help="extra Host authority accepted by DSH (repeatable)",
    )
    p.add_argument("--tls-cert", default=None, help="TLS certificate for the web listener")
    p.add_argument("--tls-key", default=None, help="TLS private key for the web listener")
    p.add_argument(
        "--hosted",
        action="store_true",
        help=(
            "per-user hosted launch: requires explicit --dsh-home and --workspace; "
            "provider keys are read only from that home"
        ),
    )
    p.add_argument(
        "--environment",
        choices=["local", "private-hosted", "public"],
        default=None,
        help=(
            "environment this instance runs in (default: local, or private-hosted with "
            "--hosted; public is only valid inside the rhobuilder-public control plane)"
        ),
    )
    p.add_argument("--no-open", action="store_true", help="do not open the web UI in a browser")
    p.add_argument("--check", action="store_true", help="run read-only checks")
    p.add_argument("--print-config", action="store_true", help="print the overlay only")
    p.add_argument("--dry-run", action="store_true", help="print overlay and argv; write nothing")
    p.add_argument("--json", action="store_true")
    p.add_argument("--timeout", type=float, default=60)
    return p


def _argv_with_mode(argv: list[str]) -> list[str]:
    """Let `--headless "task"` mean `headless "task"`, not a task parsed as the mode."""
    words = list(argv)
    bare = [word for word in words if not word.startswith("-")]
    for flag, mode in (("--headless", "headless"), ("--check", "check"), ("--web", "web")):
        if flag in words and (not bare or bare[0] not in ("web", "headless", "check")):
            words.insert(0, mode)
            break
    return words


def main(argv: list[str] | None = None) -> int:
    raw = sys.argv[1:] if argv is None else argv
    args = parser().parse_intermixed_args(_argv_with_mode(raw))
    if args.study not in (None, "none"):
        print(
            "launch_dsh: --study is retired; use --preset team for the planner hierarchy",
            file=sys.stderr,
        )
        return 2
    if args.check or args.mode == "check":
        args.check = True
    if args.headless or args.mode == "headless":
        args.mode = "headless"
    else:
        args.mode = "web"
    config = load_config()
    args.provider_env_refs = sorted(_provider_key_refs(config))
    if args.skills is None:
        default_mode = _default_work_mode(args, config)
        mode_meta = config.get("modes", {}).get(default_mode, {})
        args.skills = str(
            mode_meta.get("skill_profile")
            or config.get("studio", {}).get("default_skill_profile", "core")
        )
    if args.mode == "headless":
        slug = args.provider or str(config["harness"]["default_provider"])
        if slug not in config.get("providers", {}):
            print(f"launch_dsh: unknown provider {slug!r}", file=sys.stderr)
            return 2
        args.provider = slug
        if args.model is None:
            args.model = str(
                _provider_meta(config, slug).get("default_model")
                or config["harness"]["default_model"]
            )
    elif args.model is None:
        args.model = ""
    if args.mode not in MODES:
        args.mode = "web"
    requested_home = args.dsh_home
    home, home_note = resolve_dsh_home(args, config)
    if requested_home and os.environ.get("DSH_HOME"):
        ambient = Path(os.environ["DSH_HOME"]).expanduser().resolve()
        if ambient != home:
            home_note = (
                f"--dsh-home {home} wins over DSH_HOME={ambient} for this launch"
            )
    args.dsh_home = str(home)
    args.dsh_home_note = home_note
    if requested_home:
        args.dsh_home_source = "flag"
    elif os.environ.get("DSH_HOME"):
        args.dsh_home_source = "env"
    elif home_note:
        args.dsh_home_source = "legacy"
    else:
        args.dsh_home_source = "default"
    hosted = bool(getattr(args, "hosted", False))
    environment = getattr(args, "environment", None) or (
        "private-hosted" if hosted else "local"
    )
    if environment == "public":
        if not hosted:
            print(
                "launch_dsh: --environment public requires --hosted",
                file=sys.stderr,
            )
            return 2
        if os.environ.get("RHOBUILDER_PUBLIC_INSTANCE") != "1":
            print(
                "launch_dsh: --environment public is only valid inside the "
                "rhobuilder-public control plane",
                file=sys.stderr,
            )
            return 2
    elif environment == "private-hosted" and not hosted:
        print(
            "launch_dsh: --environment private-hosted requires --hosted",
            file=sys.stderr,
        )
        return 2
    elif environment == "local" and hosted:
        print(
            "launch_dsh: --hosted cannot run with --environment local",
            file=sys.stderr,
        )
        return 2
    args.environment = environment
    if getattr(args, "hosted", False):
        if args.mode == "headless":
            print(
                "launch_dsh: --hosted is a web-studio deployment flag; omit --headless",
                file=sys.stderr,
            )
            return 2
        # A server has no browser to open; make the intent explicit for DSH.
        args.no_open = True
        if not requested_home:
            print(
                "launch_dsh: --hosted requires an explicit --dsh-home so a user never "
                "shares another user's credential store",
                file=sys.stderr,
            )
            return 2
        if not getattr(args, "workspace", None):
            print(
                "launch_dsh: --hosted requires an explicit --workspace so users do not "
                "write the same checkout",
                file=sys.stderr,
            )
            return 2
        create = not (args.check or args.print_config or args.dry_run)
        problems, hosted_warnings = prepare_hosted(args, config, create=create)
        for warning in hosted_warnings:
            print(f"launch_dsh: {warning}", file=sys.stderr)
        if problems:
            for problem in problems:
                print(f"launch_dsh: {problem}", file=sys.stderr)
            return 2
    elif args.mode == "web":
        problems = validate_web_flags(args)
        if problems:
            for problem in problems:
                print(f"launch_dsh: {problem}", file=sys.stderr)
            return 2
    if args.check:
        checks = run_checks(args, config)
        states = _mode_states(config, checks)
        selected_mode = _default_work_mode(args, config)
        if selected_mode not in states:
            selected_mode = next(iter(states), "vibe")
        selected = states.get(selected_mode, {})
        required = set(selected.get("requires", []))
        if args.mode == "headless":
            required.add("api-key")
        failed = [check for check in checks if check.status == "fail"]
        # Only core runtime gaps block the launcher; Lean/Docker/devnet are warnings.
        blocking = [
            check
            for check in checks
            if check.status == "setup"
            and check.name in required
            and check.name not in WARN_ONLY_CHECKS
        ]
        ok = not failed and not blocking
        if failed:
            status = "failed"
        elif blocking:
            status = "setup_required"
        else:
            status = "ok"
        mode_notice = _mode_notice(states, selected_mode)
        legacy_homes = other_key_homes(args, config, home)
        if args.json:
            print(
                json.dumps(
                    {
                        "schema": CHECK_SCHEMA,
                        "ok": ok,
                        "status": status,
                        "selectedMode": selected_mode,
                        "requestedMode": selected_mode,
                        "defaultMode": config.get("studio", {}).get(
                            "default_work_mode", "end-to-end"
                        ),
                        "degraded": bool(selected.get("degraded")),
                        "modeWarnings": selected.get("warnings", []),
                        "modeNotice": mode_notice,
                        "modes": states,
                        "setupRequired": [check.name for check in blocking],
                        "hosted": bool(getattr(args, "hosted", False)),
                        "environment": environment_of(args),
                        **(
                            {
                                "hostedScrubbedRefs": list(
                                    getattr(args, "hosted_scrubbed_refs", [])
                                )
                            }
                            if getattr(args, "hosted", False)
                            else {}
                        ),
                        "dshHome": display_path(home),
                        "dshHomeSource": args.dsh_home_source,
                        "credentialStore": display_path(home / ".credentials.yaml"),
                        "storedKeyRefs": sorted(stored_key_refs(home)),
                        "wallet": {
                            "path": display_path(wallet_path(args)),
                            "configured": wallet_public(args)[0],
                            **(
                                {"address": wallet_public(args)[1]}
                                if wallet_public(args)[0]
                                else {}
                            ),
                        },
                        **(
                            {"legacyKeyHome": display_path(legacy_homes[0])}
                            if legacy_homes
                            else {}
                        ),
                        "checks": [
                            {
                                "name": c.name,
                                "status": c.status,
                                "detail": c.detail,
                                **({"hint": c.hint} if c.hint else {}),
                                **(
                                    {"requiredFor": list(c.required_for)}
                                    if c.required_for
                                    else {}
                                ),
                            }
                            for c in checks
                        ],
                    },
                    indent=2,
                )
            )
        else:
            for check in checks:
                suffix = f" ({check.hint})" if check.hint else ""
                print(f"{check.status:5} {check.name:10} {check.detail}{suffix}")
            for slug, state in states.items():
                warning_names = ", ".join(
                    str(warning["name"]) for warning in state.get("warnings", [])
                )
                suffix = f" warnings: {warning_names}" if warning_names else ""
                print(f"mode  {slug:10} selectable{suffix}")
            if mode_notice:
                print(f"dsh-check: {mode_notice}")
            print(
                "dsh-check: "
                + {
                    "ok": "ok",
                    "failed": "failed",
                    "setup_required": "setup required",
                }[status]
            )
        if home_note:
            print(f"launch_dsh: {home_note}", file=sys.stderr)
        hint = legacy_key_hint(args, config, home)
        if hint:
            print(f"launch_dsh: {hint}", file=sys.stderr)
        if failed:
            return 1
        if blocking:
            return 2
        return 0
    if args.print_config or args.dry_run:
        path_error = explicit_path_error(args)
        if path_error:
            print(f"launch_dsh: {path_error}", file=sys.stderr)
            return 1
        rhobuilder = resolve_rhobuilder(args)
        if rhobuilder is None:
            print("launch_dsh: no rhobuilder CLI and no cargo", file=sys.stderr)
            return 1
        try:
            overlay = build_overlay(args, config, rhobuilder)
        except FileNotFoundError as exc:
            print(f"launch_dsh: {exc}", file=sys.stderr)
            return 1
        print(render_yaml(overlay), end="")
        if args.dry_run:
            dsh = resolve_dsh(args, config)
            patch = patch_dir(args) / f"rhobuilder-{args.mode}.yml"
            if dsh is not None:
                print(f"# argv: {_launch_argv(args, dsh, patch, ' '.join(args.task) if args.task else None)}", file=sys.stderr)
            else:
                print(
                    "# argv: unavailable — dsh/npx was not resolved; install dsh or pass --dsh",
                    file=sys.stderr,
                )
            print(f"# env: DSH_PERMISSION_MODE={args.permission_mode} DSH_HOME={home_path(args)}", file=sys.stderr)
        return 0
    return _launch(args, config)


if __name__ == "__main__":
    raise SystemExit(main())
