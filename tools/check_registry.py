#!/usr/bin/env python3
"""Validate the committed registry: identity, pins, primitive shape and graph edges.

This is the internal consistency gate. Sibling drift (reading pinned commits with
`git show`) is a later P1 step; this checker never reports drift it did not measure.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REGISTRY = ROOT / "registry"
HEX40 = re.compile(r"^[0-9a-f]{40}$")
OWNERS = {"r-cash", "r-sure", "r-gen", "r-share", "r-print", "r-bridge", "rholo"}
STATUSES = {"scaffold", "implemented", "tested", "deployed", "unverified"}
HEX64 = re.compile(r"^[0-9a-f]{64}$")
REQUIRED_RCASH_SDK_REV = "a27e3a8227767cab2237c778aa59c4aa3c94b8cc"


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


TYPES = {
    "object": dict,
    "array": list,
    "string": str,
    "boolean": bool,
    "integer": int,
    "number": (int, float),
    "null": type(None),
}


def _type_ok(value: object, expected: str) -> bool:
    if expected in {"integer", "number"} and isinstance(value, bool):
        return False
    return isinstance(value, TYPES[expected])


def validate_schema(value: object, schema: dict, path: str = "$") -> list[str]:
    """Validate the JSON-Schema subset used by registry/schema.json."""
    errors: list[str] = []
    if "const" in schema and value != schema["const"]:
        errors.append(f"{path}: expected {schema['const']!r}")
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{path}: {value!r} is not one of {schema['enum']!r}")
    expected = schema.get("type")
    if expected is not None:
        choices = expected if isinstance(expected, list) else [expected]
        if not any(_type_ok(value, item) for item in choices):
            errors.append(f"{path}: expected {'/'.join(choices)}, got {type(value).__name__}")
            return errors
    if isinstance(value, dict):
        for key in schema.get("required", []):
            if key not in value:
                errors.append(f"{path}: missing required {key!r}")
        properties = schema.get("properties", {})
        if schema.get("additionalProperties") is False:
            for key in sorted(set(value) - set(properties)):
                errors.append(f"{path}: unexpected property {key!r}")
        for key, item in value.items():
            if key in properties:
                errors.extend(validate_schema(item, properties[key], f"{path}.{key}"))
    if isinstance(value, list) and isinstance(schema.get("items"), dict):
        for index, item in enumerate(value):
            errors.extend(validate_schema(item, schema["items"], f"{path}[{index}]"))
    return errors


def check() -> dict[str, object]:
    errors: list[str] = []
    warnings: list[str] = []
    required = [
        "schema.json",
        "pins.json",
        "genesis.json",
        "primitives.json",
        "networks/devnet.json",
        "networks/testnet.json",
        "networks/testnet.release.json",
        "install/testnet.json",
        "networks/mainnet.json",
        "networks/mainnet.activation.json",
        "campaigns/testnet.template.json",
    ]
    for name in required:
        if not (REGISTRY / name).is_file():
            errors.append(f"missing registry/{name}")
    if errors:
        return {"schema": "rhobuilder.registry-check/v1", "ok": False, "errors": errors}

    pins = load(REGISTRY / "pins.json")
    if pins.get("schema") != "rhobuilder.pins/v1":
        errors.append("pins.json: wrong schema")
    if pins.get("rust", {}).get("toolchain") != "1.95.0":
        errors.append("pins.json: rust toolchain must be 1.95.0")
    if not HEX40.match(str(pins.get("crypto", {}).get("rev", ""))):
        errors.append("pins.json: crypto rev must be 40 hex")
    r_cash = pins.get("siblings", {}).get("r-cash", {})
    if r_cash.get("rev") != "49b441dea4f5561992387ed670ab263fcd5dd164":
        errors.append("pins.json: r-cash rev must be 49b441d…")
    sdk = pins.get("sdk", {}).get("r-cash", {})
    if sdk.get("rev") != REQUIRED_RCASH_SDK_REV or not HEX40.match(str(sdk.get("rev", ""))):
        errors.append(
            f"pins.json: r-cash SDK rev must be {REQUIRED_RCASH_SDK_REV}"
        )
    cargo = (ROOT / "Cargo.toml").read_text(encoding="utf-8")
    if not re.search(
        r'rcash-sdk\s*=\s*\{[^}]*rev\s*=\s*"' + re.escape(REQUIRED_RCASH_SDK_REV) + r'"',
        cargo,
    ):
        errors.append("Cargo.toml: rcash-sdk must pin the required D-1 SDK rev")
    r_gen = pins.get("siblings", {}).get("r-gen", {})
    if set(r_gen.get("consumerPins", {})) != {"r-print", "r-sure"}:
        errors.append("pins.json: r-gen must carry r-print and r-sure consumer pins")
    for name in ("r-share", "r-print", "r-bridge"):
        sibling = pins.get("siblings", {}).get(name, {})
        if sibling.get("authoritative") is True and not HEX40.match(str(sibling.get("rev", ""))):
            errors.append(f"pins.json: {name} claims authority without a 40-hex rev")

    testnet = load(REGISTRY / "networks" / "testnet.json")
    release = load(REGISTRY / "networks" / "testnet.release.json")
    install = load(REGISTRY / "install" / "testnet.json")
    template = load(ROOT / "templates/dapp/common/configs/testnet.json")
    if release.get("schema") != "rholo.client-release/v1" or release.get("network") != "testnet":
        errors.append("networks/testnet.release.json: expected a v1 testnet release")
    for field, matcher in (("sourceSha", HEX40), ("genesisBlockHash", HEX64), ("binarySha256", HEX64)):
        if not matcher.fullmatch(str(release.get(field))):
            errors.append(f"networks/testnet.release.json: missing or invalid {field}")
    for field in ("networkId", "shardId", "genesisBlockHash"):
        if not release.get(field) or any(entry.get(field) != release[field] for entry in (testnet, install)):
            errors.append(f"testnet profile and install manifest must match release {field}")
    for field, key in (("networkId", "networkId"), ("shard_id", "shardId"),
                       ("genesisBlockHash", "genesisBlockHash"), ("node", "endpoint")):
        if template.get(field) != release.get(key):
            errors.append(f"testnet scaffold must match the release {key}")
    if testnet.get("endpoint") != release.get("endpoint"):
        errors.append("testnet endpoint must match the client release")
    if testnet.get("observed", {}).get("nodeBuild") != release.get("sourceSha"):
        errors.append("testnet observed build must match the client release source")
    signing = release.get("signing", {})
    if signing.get("scheme") != "domainV1" or signing.get("sdkRev") != REQUIRED_RCASH_SDK_REV:
        errors.append("networks/testnet.release.json: signing must name domainV1 and the required SDK rev")
    admission = release.get("httpAdmission", {})
    if admission.get("status") not in {"pending", "live"}:
        errors.append("networks/testnet.release.json: httpAdmission.status must be pending or live")
    if admission.get("status") == "live" and not str(admission.get("evidence", "")).startswith("https://"):
        errors.append("networks/testnet.release.json: live HTTP admission needs an evidence URL")
    campaign = load(REGISTRY / "campaigns" / "testnet.template.json")
    if campaign.get("schema") != "rhobuilder.campaign/v1" or campaign.get("status") != "template":
        errors.append("campaigns/testnet.template.json: expected a template campaign")
    for field in ("networkId", "shardId", "genesisBlockHash"):
        if campaign.get(field) != release.get(field):
            errors.append(f"campaign template must match release {field}")
    for app, entry in install.get("apps", {}).items():
        release_root = release.get("roots", {}).get(app, {}).get("uri")
        if release_root and entry.get("root") != release_root:
            errors.append(f"testnet install root for {app} must come from the client release")
        if entry.get("verified") and not release_root:
            evidence = entry.get("evidence", {})
            if (evidence.get("finalized") is not True
                    or evidence.get("genesisBlockHash") != release.get("genesisBlockHash")
                    or not evidence.get("deployId")):
                errors.append(f"testnet install root for {app} needs finalized evidence from the current genesis")
    for app, entry in release.get("roots", {}).items():
        if (not str(entry.get("uri", "")).startswith("rho:id:")
                or not str(entry.get("evidence", "")).startswith("https://")):
            errors.append(f"testnet root for {app} is missing a registry URI or evidence")
    if testnet.get("deploy") != "gated":
        errors.append("networks/testnet.json: deploy must be gated")
    if not testnet.get("faucet"):
        errors.append("networks/testnet.json: faucet must be recorded")

    devnet = load(REGISTRY / "networks" / "devnet.json")
    if devnet.get("deploy") != "allowed":
        errors.append("networks/devnet.json: deploy must be allowed")
    mainnet = load(REGISTRY / "networks" / "mainnet.json")
    if mainnet.get("status") != "unavailable" or mainnet.get("deploy") != "refused":
        errors.append("networks/mainnet.json: must be unavailable/refused")
    activation = load(REGISTRY / "networks" / "mainnet.activation.json")
    if activation.get("schema") != "rhobuilder.mainnet-activation/v1":
        errors.append("networks/mainnet.activation.json: wrong schema")
    if activation.get("status") != "refused":
        errors.append("networks/mainnet.activation.json: status must stay refused")
    expected_ids = {
        "network-profile", "identity-qualified", "client-release", "signing-sdk",
        "http-admission", "verified-roots", "approved-campaign", "operator-activation",
    }
    required_ids = {entry.get("id") for entry in activation.get("required", [])}
    if required_ids != expected_ids:
        errors.append("networks/mainnet.activation.json: required ids do not match the gate")
    if activation.get("signing", {}).get("sdkRev") != REQUIRED_RCASH_SDK_REV:
        errors.append("networks/mainnet.activation.json: signing sdkRev must match")
    if mainnet.get("endpoint") is not None or mainnet.get("genesisBlockHash") is not None:
        errors.append("networks/mainnet.json: must not name an endpoint or genesis while refused")
    if mainnet.get("activationProfile") != "networks/mainnet.activation.json":
        errors.append("networks/mainnet.json: must point at the activation profile")

    registry = load(REGISTRY / "primitives.json")
    if registry.get("schema") != "rhobuilder.registry/v1":
        errors.append("primitives.json: wrong schema")
    schema = load(REGISTRY / "schema.json")
    for problem in validate_schema(registry, schema):
        errors.append(f"primitives.json schema: {problem}")
    primitives = registry.get("primitives", [])
    ids: set[str] = set()
    for primitive in primitives:
        pid = primitive.get("id", "")
        if not pid:
            errors.append("primitives.json: primitive without id")
            continue
        if pid in ids:
            errors.append(f"primitives.json: duplicate id {pid}")
        ids.add(pid)
        if primitive.get("owner") not in OWNERS:
            errors.append(f"primitives.json: {pid} has unknown owner {primitive.get('owner')!r}")
        if primitive.get("status") not in STATUSES:
            errors.append(f"primitives.json: {pid} has unknown status {primitive.get('status')!r}")
        if not primitive.get("source"):
            errors.append(f"primitives.json: {pid} has no source")
        pin = primitive.get("pinnedCommit", "")
        if pin != "TBD-review-required" and not HEX40.match(str(pin)):
            errors.append(f"primitives.json: {pid} pin is neither 40-hex nor TBD-review-required")
        if pin == "TBD-review-required" and primitive.get("status") != "unverified":
            errors.append(f"primitives.json: {pid} has a placeholder pin and must stay unverified")
        for network, entry in primitive.get("networks", {}).items():
            if entry.get("verified") not in {"lookup", "manifest", "unverified", "candidate", "missing", "mismatch"}:
                errors.append(f"primitives.json: {pid}/{network} has unknown verified value")
    kinds = {primitive.get("id"): primitive.get("kind") for primitive in primitives}
    if kinds.get("rsure.claim") != "insurance-claim":
        errors.append("primitives.json: rsure.claim must be an insurance-claim")
    if kinds.get("rgen.claim") != "knowledge-claim":
        errors.append("primitives.json: rgen.claim must be a knowledge-claim")

    vertices = {vertex.get("id") for vertex in registry.get("vertices", [])}
    edge_ids: set[str] = set()
    for edge in registry.get("edges", []):
        eid = edge.get("id", "")
        if not eid:
            errors.append("primitives.json: edge without id")
        elif eid in edge_ids:
            errors.append(f"primitives.json: duplicate edge {eid}")
        edge_ids.add(eid)
        for endpoint in ("from", "to"):
            if edge.get(endpoint) not in vertices:
                errors.append(f"primitives.json: edge {eid} names unknown vertex {edge.get(endpoint)!r}")

    genesis = load(REGISTRY / "genesis.json")
    if genesis.get("schema") != "rhobuilder.genesis/v1":
        errors.append("genesis.json: wrong schema")
    if len(genesis.get("contracts", [])) < 4:
        errors.append("genesis.json: expected the 4 hardcodable contracts")
    if len(genesis.get("rgov", [])) < 11:
        errors.append("genesis.json: expected the rgov constants")
    if len(genesis.get("native", [])) < 3:
        errors.append("genesis.json: expected the native channels")

    if not primitives:
        warnings.append("primitives.json: catalog is empty")
    if any(primitive.get("status") == "unverified" for primitive in primitives):
        warnings.append("primitives.json: some primitives are unverified")

    return {
        "schema": "rhobuilder.registry-check/v1",
        "ok": not errors,
        "errors": errors,
        "warnings": warnings,
        "primitives": len(primitives),
        "edges": len(edge_ids),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    report = check()
    if not report["ok"]:
        report["hint"] = (
            "Fix the committed registry catalog (pins, identity, graph); "
            "`make registry-drift` compares sibling checkouts."
        )
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(
            f"registry-check: {'ok' if report['ok'] else 'failed'} "
            f"({report.get('primitives', 0)} primitives, {report.get('edges', 0)} edges)"
        )
        for item in report.get("errors", []):
            print(f"  error: {item}")
        for item in report.get("warnings", []):
            print(f"  warn: {item}")
        if not report["ok"]:
            print(f"  next: {report['hint']}")
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
