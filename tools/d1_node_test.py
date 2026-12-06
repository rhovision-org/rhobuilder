#!/usr/bin/env python3
"""Qualify the D-1 signed path against a disposable patched rholo node.

This target is explicit and manual; it is not part of `make check`. It never contacts
public testnet and never spends a public faucet.

Environment:
  RHOLO_D1_NODE       Binary/image description for the evidence record (required to run).
  RHOLO_D1_ENDPOINT   Node HTTP endpoint (default http://127.0.0.1:40403).
  RHOLO_D1_KEYS       Optional funded devnet keys file for the success path.
  RHOLO_D1_IMAGE_DIGEST  Optional artifact SHA-256 to record.
  RHOBUILDER_BIN      CLI binary (default target/debug/rhobuilder).

Without RHOLO_D1_NODE it reports `not_run` and exits 2: a check that did not run is not a
pass.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ZERO = "00" * 32


def get_json(endpoint: str, path: str) -> dict:
    with urllib.request.urlopen(f"{endpoint.rstrip('/')}{path}", timeout=20) as response:
        return json.load(response)


def observe(endpoint: str) -> dict:
    status = get_json(endpoint, "/api/v1/status")
    blocks = get_json(endpoint, "/api/blocks/0/0")
    zero = next(
        (block for block in blocks if block.get("blockNumber") == 0),
        blocks[0] if blocks else {},
    )
    return {
        "endpoint": endpoint,
        "networkId": status.get("networkId"),
        "shardId": status.get("shardId"),
        "genesisBlockHash": zero.get("blockHash"),
        "nodeVersion": (status.get("version") or {}).get("node"),
    }


def write_profile(registry: Path, observed: dict, genesis: str | None = None) -> None:
    path = registry / "networks" / "devnet.json"
    profile = json.loads(path.read_text(encoding="utf-8"))
    profile.update(
        {
            "networkId": observed["networkId"],
            "shardId": observed["shardId"],
            "genesisBlockHash": genesis or observed["genesisBlockHash"],
            "endpoint": observed["endpoint"],
            "status": "local",
            "deploy": "allowed",
            "observed": {
                "nodeBuild": observed.get("nodeVersion"),
                "networkId": observed["networkId"],
                "genesisBlockHash": genesis or observed["genesisBlockHash"],
            },
        }
    )
    path.write_text(json.dumps(profile, indent=2) + "\n", encoding="utf-8")


def run(args: list[str], cwd: Path) -> tuple[int, dict | None, str]:
    completed = subprocess.run(
        args, cwd=cwd, capture_output=True, text=True, timeout=900
    )
    payload = None
    text = completed.stdout.strip()
    if text.startswith("{"):
        try:
            payload = json.loads(text)
        except json.JSONDecodeError:
            payload = None
    return completed.returncode, payload, (completed.stderr or text)[-2000:]


def report(status: str, checks: list[dict], **extra: object) -> dict:
    return {
        "schema": "rhobuilder.d1-node-test/v1",
        "status": status,
        "node": {
            "name": os.environ.get("RHOLO_D1_NODE", ""),
            "imageDigest": os.environ.get("RHOLO_D1_IMAGE_DIGEST", ""),
        },
        "checks": checks,
        **extra,
    }


def main() -> int:
    node = os.environ.get("RHOLO_D1_NODE", "").strip()
    if not node:
        print(
            json.dumps(
                report(
                    "not_run",
                    [],
                    reason="RHOLO_D1_NODE is not set; a disposable patched node is required",
                ),
                indent=2,
            )
        )
        return 2
    endpoint = os.environ.get("RHOLO_D1_ENDPOINT", "http://127.0.0.1:40403")
    binary = os.environ.get("RHOBUILDER_BIN", str(ROOT / "target" / "debug" / "rhobuilder"))
    keys_env = os.environ.get("RHOLO_D1_KEYS", "").strip()
    checks: list[dict] = []
    temp = Path(tempfile.mkdtemp(prefix="rhobuilder-d1-"))
    try:
        observed = observe(endpoint)
        if not observed.get("genesisBlockHash") or not observed.get("networkId"):
            print(json.dumps(report("not_run", checks, reason="node identity is incomplete"), indent=2))
            return 2
        registry = temp / "registry"
        shutil.copytree(ROOT / "registry", registry)
        write_profile(registry, observed)

        code, payload, detail = run(
            [binary, "--json", "--registry", str(registry), "chain", "probe", "--network", "devnet"],
            temp,
        )
        probe_ok = code == 0 and (payload or {}).get("ok") is True
        checks.append({"name": "identity-probe", "status": "pass" if probe_ok else "fail", "detail": detail})
        if not probe_ok:
            print(json.dumps(report("failed", checks, observed=observed), indent=2))
            return 1

        keys = Path(keys_env) if keys_env else temp / "keys.json"
        if not keys_env:
            code, _, detail = run(
                [binary, "--json", "baseline", "keygen", "--network", "devnet", "--out", str(keys), "--force"],
                temp,
            )
            if code != 0:
                checks.append({"name": "keygen", "status": "fail", "detail": detail})
                print(json.dumps(report("failed", checks), indent=2))
                return 1

        # Wrong genesis must refuse before any signed bytes leave the client.
        write_profile(registry, observed, genesis=ZERO)
        code, payload, detail = run(
            [
                binary, "--json", "--registry", str(registry), "chain", "call",
                "--network", "devnet", "--keys", str(keys), "--term", "Nil", "--execute",
            ],
            temp,
        )
        refused = code != 0 and "genesis" in (detail + json.dumps(payload or {})).lower()
        checks.append(
            {
                "name": "wrong-genesis-refusal",
                "status": "pass" if refused else "fail",
                "detail": detail,
            }
        )
        write_profile(registry, observed)

        if not keys_env:
            checks.append(
                {
                    "name": "d1-signed-deploy",
                    "status": "not_run",
                    "detail": "set RHOLO_D1_KEYS to a funded keystore for the success path",
                }
            )
            print(json.dumps(report("partial", checks, observed=observed), indent=2))
            return 2

        code, payload, detail = run(
            [
                binary, "--json", "--registry", str(registry), "chain", "call",
                "--network", "devnet", "--keys", str(keys), "--term", "Nil", "--execute",
            ],
            temp,
        )
        deploy_ok = code == 0 and (payload or {}).get("ok") is True
        checks.append(
            {
                "name": "d1-signed-deploy",
                "status": "pass" if deploy_ok else "fail",
                "detail": detail,
                "deployId": (payload or {}).get("deployId"),
            }
        )

        code, payload, detail = run(
            [
                binary, "--json", "--registry", str(registry), "chain", "call",
                "--network", "devnet", "--keys", str(keys), "--term", "Nil",
                "--execute", "--legacy-signing",
            ],
            temp,
        )
        legacy_refused = code != 0
        checks.append(
            {
                "name": "legacy-refusal",
                "status": "pass" if legacy_refused else "fail",
                "detail": detail,
            }
        )
        ok = all(check["status"] == "pass" for check in checks)
        print(json.dumps(report("pass" if ok else "failed", checks, observed=observed), indent=2))
        return 0 if ok else 1
    finally:
        shutil.rmtree(temp, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
