#!/usr/bin/env python3
"""The network-access rule: fake in CI, live opt-in.

Fake mode is deterministic and uses no sockets. Live mode probes the local devnet and the
public testnet read-only, never writes, funds or deploys, and returns `not_run` exit 2 when a
required target is unreachable, unhealthy or rate-limited. Mainnet is checked from its
profile only and must be refused before any HTTP.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INTENT = Path("access/intent.json")
TESTNET_PROFILE = Path("registry/networks/testnet.json")
MAINNET_PROFILE = Path("registry/networks/mainnet.json")

EXPECTED = {
    "devnet": {"read": "allowed", "faucet": "local-validator", "deploy": "allowed", "pre_http_refusal": False},
    "testnet": {
        "read": "allowed-without-key",
        "faucet": "address-only",
        "deploy": "gated",
        "pre_http_refusal": False,
    },
    "mainnet": {
        "read": "profile-only",
        "faucet": "none",
        "deploy": "refused",
        "pre_http_refusal": True,
    },
}


def load_intent(root: Path) -> dict:
    return json.loads((root / INTENT).read_text(encoding="utf-8"))


def fake(root: Path = ROOT) -> tuple[int, dict]:
    errors: list[str] = []
    document = load_intent(root)
    claim_ids = {claim["id"] for claim in document.get("network_claims", [])}
    results: list[dict] = []
    for network in document.get("networks", []):
        name = network.get("id")
        expected = EXPECTED.get(name)
        if not expected:
            errors.append(f"{name}: unknown network")
            continue
        for field, value in expected.items():
            if network.get(field) != value:
                errors.append(f"{name}: {field} is {network.get(field)!r}, expected {value!r}")
        for test_id in network.get("tests", []):
            if test_id not in claim_ids:
                errors.append(f"{name}: test {test_id} is not a network claim")
        results.append({"network": name, "mode": "fake", "status": "pass"})
    if len(results) != 3:
        errors.append(f"expected three networks, measured {len(results)}")
    return (1 if errors else 0), {
        "schema": "rhobuilder.network-access/v1",
        "mode": "fake",
        "ok": not errors,
        "status": "pass" if not errors else "fail",
        "results": results,
        "errors": errors,
    }


def not_run(reason: str) -> dict:
    return {
        "schema": "rhobuilder.network-access/v1",
        "mode": "live",
        "ok": False,
        "status": "not_run",
        "reason": reason,
        "results": [],
    }


def get_json(url: str, timeout: float) -> tuple[int, dict]:
    request = urllib.request.Request(url, headers={"accept": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as exc:
        return exc.code, {}


def live(root: Path = ROOT, environ: dict | None = None, timeout: float = 5.0) -> tuple[int, dict]:
    env = dict(os.environ if environ is None else environ)
    if env.get("RHOBUILDER_NETWORK_OPT_IN") != "1":
        return 2, not_run("set RHOBUILDER_NETWORK_OPT_IN=1 to probe the live networks")

    results: list[dict] = []
    devnet = env.get("RHOBUILDER_NODE", "http://localhost:40403").rstrip("/")
    try:
        status_code, status = get_json(f"{devnet}/api/v1/status", timeout)
    except (urllib.error.URLError, OSError, json.JSONDecodeError) as exc:
        return 2, not_run(f"the local devnet {devnet} is unreachable: {exc}")
    if status_code != 200 or status.get("degraded") != "normal":
        return 2, not_run(f"the local devnet {devnet} is degraded (HTTP {status_code})")
    results.append({"network": "devnet", "mode": "live", "status": "pass"})

    profile = json.loads((root / TESTNET_PROFILE).read_text(encoding="utf-8"))
    endpoint = profile.get("endpoint")
    if not endpoint:
        return 2, not_run("the testnet profile has no endpoint")
    try:
        status_code, status = get_json(f"{endpoint.rstrip('/')}/api/v1/status", timeout)
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            return 2, not_run("the public testnet is rate-limited (HTTP 429)")
        return 2, not_run(f"the public testnet is unreachable (HTTP {exc.code})")
    except (urllib.error.URLError, OSError, json.JSONDecodeError) as exc:
        return 2, not_run(f"the public testnet {endpoint} is unreachable: {exc}")
    if status_code == 429:
        return 2, not_run("the public testnet is rate-limited (HTTP 429)")
    if status_code != 200:
        return 2, not_run(f"the public testnet is unhealthy (HTTP {status_code})")
    results.append(
        {
            "network": "testnet",
            "mode": "live",
            "status": "pass",
            "networkId": status.get("networkId"),
            "readOnly": True,
        }
    )

    mainnet = json.loads((root / MAINNET_PROFILE).read_text(encoding="utf-8"))
    if mainnet.get("deploy") != "refused" or mainnet.get("endpoint") is not None:
        return 1, {
            "schema": "rhobuilder.network-access/v1",
            "mode": "live",
            "ok": False,
            "status": "fail",
            "results": results,
            "errors": ["mainnet must be refused with no endpoint before any HTTP"],
        }
    results.append({"network": "mainnet", "mode": "live", "status": "pass", "refused": True})
    return 0, {
        "schema": "rhobuilder.network-access/v1",
        "mode": "live",
        "ok": True,
        "status": "pass",
        "results": results,
        "errors": [],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--fake", action="store_true", help="deterministic, no sockets")
    parser.add_argument("--live", action="store_true", help="opt-in read-only live probes")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    if args.live:
        code, payload = live()
    else:
        code, payload = fake()
    if args.json:
        print(json.dumps(payload, indent=2))
    elif payload["status"] == "not_run":
        print(f"network-access: not_run ({payload.get('reason', '')})")
    elif code == 0:
        print(f"network-access: ok ({payload['mode']})")
    else:
        print(f"network-access: fail ({payload['mode']})", file=sys.stderr)
        for error in payload.get("errors", []):
            print(f"  - {error}", file=sys.stderr)
    return code


if __name__ == "__main__":
    sys.exit(main())
