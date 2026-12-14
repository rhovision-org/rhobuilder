#!/usr/bin/env python3
"""Check the access intent and bind it to executable tests.

`access/intent.json` is the single source of truth for the two independent access paths
(AI model provider and deploy wallet), the network capability matrix, and the agent
boundary rules. This checker:

- validates the schema, ids, tokens and acceptance-criteria references;
- extracts the real surface from source and compares it symmetrically with the intent, so
  a route or tool added without an intent entry fails;
- requires every claim to carry an adjacent `@access:<ID>` tag on the exact test named by
  the intent, and every tag to resolve to a declared claim;
- renders `docs/src/access-model.md` deterministically and fails when the page is stale;
- fails when any count is zero: a check that did not run is not a pass.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INTENT = Path("access/intent.json")
PAGE = Path("docs/src/access-model.md")
SPEC = Path("docs/src/studio-spec.md")

ID_RE = re.compile(r"^(A|T|I|N|R|C|H|G|TP|F|R)-[A-Z0-9-]+$")
TAG_RE = re.compile(r"@access:([A-Z0-9-]+)")
JS_TEST_RE = re.compile(r"\b(?:test|it)\(\s*(['\"])(.*?)\1")
PY_TEST_RE = re.compile(r"^\s*def\s+(test_[A-Za-z0-9_]+)\s*\(")
RUST_TEST_RE = re.compile(r"^\s*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z0-9_]+)\s*\(")
AC_RE = re.compile(r"\|\s*(AC\d+)\s*\|")

SURFACE_FILES = {
    "studio.host": Path("agents/deepseek/ui/index.js"),
    "studio.client": Path("agents/deepseek/ui/client.js"),
    "plugin": Path("agents/deepseek/plugin/index.js"),
    "mcp": Path("mcp/server.mjs"),
    "public.host": Path("deploy/public-hosting/src/server.mjs"),
}

SURFACE_KEYS = {
    "studio.host": "studio_host_routes",
    "studio.client": "client_wallet_endpoints",
    "plugin": "plugin_tools",
    "mcp": "mcp_tools",
    "template": "template_exports",
    "cli": "cli_commands",
    "public.host": "public_host_routes",
}

TOP_KEYS = (
    "schema",
    "capabilities",
    "networks",
    "surfaces",
    "actions",
    "transitions",
    "invariants",
    "network_claims",
    "agent_rules",
    "full_access",
)

CLAIM_LISTS = ("transitions", "invariants", "network_claims", "agent_rules")


def read_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def read_lines(path: Path) -> list[str]:
    try:
        return path.read_text(encoding="utf-8").splitlines()
    except UnicodeDecodeError:
        return path.read_text(encoding="utf-8", errors="replace").splitlines()


def load(root: Path = ROOT) -> dict:
    return read_json(root / INTENT)


def _kebab(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "-", name).lower()


def _enum_blocks(text: str) -> dict[str, str]:
    blocks: dict[str, str] = {}
    for match in re.finditer(r"(?m)^enum\s+([A-Za-z0-9_]+)\s*\{", text):
        start = match.end()
        depth = 1
        index = start
        while index < len(text) and depth:
            char = text[index]
            if char == "{":
                depth += 1
            elif char == "}":
                depth -= 1
            index += 1
        if depth:
            raise ValueError(f"unterminated enum {match.group(1)}")
        blocks[match.group(1)] = text[start : index - 1]
    return blocks


def extract_cli_commands(text: str) -> set[str]:
    """Resolve clap Subcommand enums from the Rust source, including nested commands."""
    blocks = _enum_blocks(text)
    if "Command" not in blocks:
        raise ValueError("main.rs has no top-level Command enum")
    variants: dict[str, list[tuple[str, str]]] = {}
    for name, body in blocks.items():
        starts = list(re.finditer(r"(?m)^    ([A-Z][A-Za-z0-9]*)\b", body))
        rows: list[tuple[str, str]] = []
        for index, match in enumerate(starts):
            end = starts[index + 1].start() if index + 1 < len(starts) else len(body)
            rows.append((match.group(1), body[match.start() : end]))
        variants[name] = rows

    commands: set[str] = set()

    def walk(enum_name: str, prefix: list[str], seen: tuple[str, ...]) -> None:
        if enum_name in seen:
            raise ValueError(f"recursive subcommand enum {enum_name}")
        if enum_name not in variants:
            raise ValueError(f"unknown subcommand enum {enum_name}")
        for variant, block in variants[enum_name]:
            path = [*prefix, _kebab(variant)]
            nested = re.search(r"command:\s*([A-Z][A-Za-z0-9_]*Command)", block)
            if nested:
                walk(nested.group(1), path, (*seen, enum_name))
            else:
                commands.add(" ".join(path))

    walk("Command", [], ())
    return commands


def extract_surfaces(root: Path) -> dict[str, set[str]]:
    """Extract the declared surface from the real source."""
    found: dict[str, set[str]] = {key: set() for key in SURFACE_KEYS.values()}

    host = (root / SURFACE_FILES["studio.host"]).read_text(encoding="utf-8", errors="replace")
    for path in re.findall(r"path === '([^']+)'", host):
        found["studio_host_routes"].add(path)
    for kind, path in re.findall(
        r"web\.register\(\{\s*kind:\s*'([^']+)',\s*path:\s*'([^']+)'", host, re.S
    ):
        if kind in {"exact", "prefix"} and path != "/rhobuilder/api":
            found["studio_host_routes"].add(path)
    entry = re.search(r"ENTRY_PATHS\s*=\s*\[([^\]]+)\]", host)
    if entry:
        for path in re.findall(r"'([^']+)'", entry.group(1)):
            found["studio_host_routes"].add(path)

    client = (root / SURFACE_FILES["studio.client"]).read_text(encoding="utf-8", errors="replace")
    for path in re.findall(r"walletPost\(\s*'([^']+)'", client):
        found["client_wallet_endpoints"].add(path)
    for path in re.findall(r"/rhobuilder/api(/wallet[^'\"`$\s?]*)", client):
        found["client_wallet_endpoints"].add(path)

    plugin = (root / SURFACE_FILES["plugin"]).read_text(encoding="utf-8", errors="replace")
    for name in re.findall(r"name:\s*['\"]rhobuilder_[a-z0-9_]+['\"]", plugin):
        found["plugin_tools"].add(re.search(r"rhobuilder_[a-z0-9_]+", name).group(0))

    mcp = (root / SURFACE_FILES["mcp"]).read_text(encoding="utf-8", errors="replace")
    for name in re.findall(r"name:\s*['\"]rhobuilder_[a-z0-9_]+['\"]", mcp):
        found["mcp_tools"].add(re.search(r"rhobuilder_[a-z0-9_]+", name).group(0))

    public_server = (root / SURFACE_FILES["public.host"]).read_text(encoding="utf-8", errors="replace")
    for path in re.findall(r'pathname === "([^"]+)"', public_server):
        found["public_host_routes"].add(path)
    if "pathname.match(/^\\/oauth\\/" in public_server:
        found["public_host_routes"].add("/oauth/<provider>/start")
        found["public_host_routes"].add("/oauth/<provider>/callback")

    template_sources: list[str] = []
    template_root = root / "templates/dapp/full/web/src"
    for path in sorted(template_root.rglob("*.ts")) + sorted(template_root.rglob("*.tsx")):
        if path.name.endswith(".test.ts") or path.name.endswith(".test.tsx"):
            continue
        template_sources.append(path.read_text(encoding="utf-8", errors="replace"))
    blob = "\n".join(template_sources)
    for name in re.findall(r"\b(?:export\s+(?:async\s+)?function|export\s+const)\s+([A-Za-z_][A-Za-z0-9_]*)", blob):
        found["template_exports"].add(name)

    main_rs = (root / "crates/rhobuilder-cli/src/main.rs").read_text(
        encoding="utf-8", errors="replace"
    )
    found["cli_commands"].update(extract_cli_commands(main_rs))
    return found


def scan_tags(root: Path) -> tuple[dict[str, list[tuple[str, str]]], list[str]]:
    """Find @access tags and the test declaration within the next three lines."""
    tags: dict[str, list[tuple[str, str]]] = {}
    errors: list[str] = []
    paths: list[Path] = []
    paths += sorted((root / "agents/deepseek/ui/test").glob("*.test.mjs"))
    paths += sorted((root / "deploy/public-hosting/test").glob("*.test.mjs"))
    paths += sorted((root / "tools/tests").glob("test_*.py"))
    # The access-intent checker's own fixtures embed @access tags in temporary trees; they
    # are not claims and must not be scanned as if they were.
    paths = [path for path in paths if path.name != "test_check_access_intent.py"]
    for base in (root / "crates", root / "templates/dapp/full/web/src"):
        paths += sorted(base.rglob("*.test.ts"))
        paths += sorted(base.rglob("*.test.tsx"))
        paths += sorted(base.rglob("*.rs"))
    seen_files: set[Path] = set()
    for path in paths:
        if path in seen_files or not path.is_file():
            continue
        seen_files.add(path)
        lines = read_lines(path)
        rel = str(path.relative_to(root))
        for index, line in enumerate(lines):
            for tag in TAG_RE.findall(line):
                declaration: tuple[str, str] | None = None
                for offset in range(1, 4):
                    if index + offset >= len(lines):
                        break
                    candidate = lines[index + offset]
                    match = JS_TEST_RE.search(candidate)
                    if match:
                        declaration = (rel, match.group(2))
                        break
                    match = PY_TEST_RE.search(candidate)
                    if match:
                        declaration = (rel, match.group(1))
                        break
                    match = RUST_TEST_RE.search(candidate)
                    if match and path.suffix == ".rs":
                        declaration = (rel, match.group(1))
                        break
                if declaration is None:
                    errors.append(f"{rel}:{index + 1}: @access:{tag} has no test declaration within 3 lines")
                    continue
                tags.setdefault(tag, []).append(declaration)
    return tags, errors


def claims_of(intent: dict) -> list[dict]:
    claims: list[dict] = []
    for key in CLAIM_LISTS:
        claims.extend(intent.get(key, []))
    return claims


def validate(intent: dict, root: Path = ROOT) -> list[str]:
    errors: list[str] = []
    for key in TOP_KEYS:
        if key not in intent:
            errors.append(f"intent: missing top-level {key}")
    if intent.get("schema") != "rhobuilder.access-intent/v1":
        errors.append("intent: schema must be rhobuilder.access-intent/v1")
    if errors:
        return errors

    capabilities = {item.get("id"): item for item in intent["capabilities"]}
    for item in intent["capabilities"]:
        for field in ("id", "kind", "owner", "states", "provides"):
            if field not in item:
                errors.append(f"capability {item.get('id', '?')}: missing {field}")

    def token_ok(token: str) -> bool:
        if not isinstance(token, str):
            return False
        if token.startswith("cap."):
            cap_id, _, state = token.partition(":")
            if cap_id not in capabilities:
                return False
            return bool(state) and state in capabilities[cap_id].get("states", [])
        return True

    for token in intent["full_access"].get("all_of", []):
        if not token_ok(token):
            errors.append(f"full_access: unknown token {token}")
    for token in intent["full_access"].get("deploy_requires", []):
        if not token_ok(token):
            errors.append(f"full_access: unknown token {token}")

    networks = {item.get("id") for item in intent["networks"]}
    network_claim_ids = {item.get("id") for item in intent["network_claims"]}
    for network in intent["networks"]:
        if network.get("id") not in {"devnet", "testnet", "mainnet"}:
            errors.append(f"network {network.get('id')}: unknown network id")
        if network.get("deploy") not in {"allowed", "gated", "refused"}:
            errors.append(f"network {network.get('id')}: bad deploy value")
        for test_id in network.get("tests", []):
            if test_id not in network_claim_ids:
                errors.append(f"network {network.get('id')}: test {test_id} is not a network claim")

    spec = (root / SPEC).read_text(encoding="utf-8")
    acceptance = set(AC_RE.findall(spec))

    seen_ids: dict[str, str] = {}
    for key in ("actions",) + CLAIM_LISTS:
        for item in intent[key]:
            item_id = item.get("id", "")
            if not ID_RE.match(item_id):
                errors.append(f"{key}: bad id {item_id!r}")
            if item_id in seen_ids:
                errors.append(f"{key}: duplicate id {item_id} (also in {seen_ids[item_id]})")
            seen_ids[item_id] = key
            ac = item.get("acceptance")
            if ac and ac not in acceptance:
                errors.append(f"{item_id}: acceptance {ac} is not in {SPEC}")

    for claim in claims_of(intent):
        test = claim.get("test")
        if not isinstance(test, dict) or not test.get("file") or not test.get("name"):
            errors.append(f"{claim.get('id')}: missing bound test file/name")
            continue
        if not (root / test["file"]).is_file():
            errors.append(f"{claim.get('id')}: test file does not exist: {test['file']}")

    # Surface symmetry.
    try:
        extracted = extract_surfaces(root)
    except (OSError, ValueError) as exc:
        return errors + [f"surface extraction failed: {exc}"]
    declared: dict[str, set[str]] = {key: set() for key in SURFACE_KEYS.values()}
    for action in intent["actions"]:
        surface = action.get("surface")
        if surface not in SURFACE_KEYS:
            errors.append(f"{action.get('id')}: unknown surface {surface!r}")
            continue
        if not action.get("items"):
            errors.append(f"{action.get('id')}: no items")
        for item in action.get("items", []):
            if item in declared[SURFACE_KEYS[surface]]:
                errors.append(f"{action.get('id')}: duplicate item {item}")
            declared[SURFACE_KEYS[surface]].add(item)
    for key, declared_items in declared.items():
        listed = set(intent["surfaces"].get(key, []))
        for item in sorted(declared_items - listed):
            errors.append(f"surfaces.{key}: action declares {item} but the surface list omits it")
        for item in sorted(listed - declared_items):
            errors.append(f"surfaces.{key}: surface lists {item} but no action declares it")
        for item in sorted(extracted[key] - declared_items):
            errors.append(f"surfaces.{key}: source has undeclared {item!r}")
        for item in sorted(declared_items - extracted[key]):
            errors.append(f"surfaces.{key}: intent declares {item!r} but source has no such entry")

    # Client wallet actions and CLI commands exist in source.
    client_text = (root / SURFACE_FILES["studio.client"]).read_text(encoding="utf-8", errors="replace")
    for name in intent["surfaces"].get("client_wallet_actions", []):
        pattern = re.compile(rf"(?:async\s+)?function\s+{re.escape(name)}\b|const\s+{re.escape(name)}\s*=")
        if not pattern.search(client_text):
            errors.append(f"client_wallet_actions: {name} is not defined in {SURFACE_FILES['studio.client']}")
    # Bidirectional test binding.
    tags, tag_errors = scan_tags(root)
    errors.extend(tag_errors)
    by_id = {claim.get("id"): claim for claim in claims_of(intent)}
    for claim in claims_of(intent):
        claim_id = claim.get("id")
        bound = claim.get("test", {})
        found = tags.get(claim_id, [])
        if not found:
            errors.append(f"{claim_id}: no test carries @access:{claim_id}")
            continue
        if len(found) > 1:
            errors.append(f"{claim_id}: tagged on {len(found)} tests; bind exactly one")
        expected = (bound.get("file"), bound.get("name"))
        if found[0] != expected:
            errors.append(
                f"{claim_id}: tag points at {found[0][0]} :: {found[0][1]!r}, "
                f"intent names {expected[0]} :: {expected[1]!r}"
            )
    for tag, found in tags.items():
        if tag not in by_id:
            errors.append(f"{found[0][0]}: @access:{tag} has no intent claim")

    # Nonzero measurement.
    for key in CLAIM_LISTS + ("actions",):
        if not intent[key]:
            errors.append(f"intent: {key} is empty; a check that did not run is not a pass")
    if not tags:
        errors.append("intent: no @access tags were found; a check that did not run is not a pass")
    return errors


def counts(intent: dict) -> dict[str, int]:
    claims = claims_of(intent)
    tests = {(claim.get("test", {}).get("file"), claim.get("test", {}).get("name")) for claim in claims}
    return {
        "transitions": len(intent["transitions"]),
        "invariants": len(intent["invariants"]),
        "network_claims": len(intent["network_claims"]),
        "agent_rules": len(intent["agent_rules"]),
        "actions": len(intent["actions"]),
        "tests": len(tests),
    }


def cell(text: object) -> str:
    return str(text).replace("|", "\\|").replace("\n", " ")


def render(intent: dict) -> str:
    count = counts(intent)
    lines: list[str] = [
        "# Access model",
        "",
        "> Generated from `access/intent.json` by `tools/check_access_intent.py`. Edit the",
        "> intent, then run `make access-render`. Hand edits to this page fail the checker.",
        "",
        cell(intent["summary"]),
        "",
        "## Full access",
        "",
        f"- Full access means: {', '.join(f'`{token}`' for token in intent['full_access']['all_of'])}.",
        f"- A deploy requires: {', '.join(f'`{token}`' for token in intent['full_access']['deploy_requires'])}.",
        f"- Never: {', '.join(f'`{token}`' for token in intent['full_access']['never'])}.",
        f"- Independence: {cell(intent['full_access']['independence'])}",
        "",
        "## Capabilities",
        "",
        "| Capability | Kind | Owner | States | Provides |",
        "|---|---|---|---|---|",
    ]
    for cap in intent["capabilities"]:
        lines.append(
            f"| `{cap['id']}` | {cell(cap['kind'])} | {cell(cap['owner'])} | "
            f"{cell(', '.join(cap['states']))} | {cell(', '.join(cap['provides']))} |"
        )
    lines += [
        "",
        "## Networks",
        "",
        "| Network | Read | Faucet | Deploy | Refused before HTTP | Requires |",
        "|---|---|---|---|---|---|",
    ]
    for network in intent["networks"]:
        lines.append(
            f"| {network['id']} | {cell(network['read'])} | {cell(network['faucet'])} | "
            f"{cell(network['deploy'])} | {'yes' if network['pre_http_refusal'] else 'no'} | "
            f"{cell(', '.join(network.get('requires', [])))} |"
        )
    lines += [
        "",
        "## Counts",
        "",
        f"- The access intent binds `{count['transitions']}` transitions, `{count['invariants']}` "
        f"invariants, `{count['actions']}` actions and `{count['tests']}` tests.",
        "",
        "## Actions",
        "",
        "| Id | Surface | Items | Requires | Acceptance |",
        "|---|---|---|---|---|",
    ]
    for action in intent["actions"]:
        lines.append(
            f"| {action['id']} | {action['surface']} | {cell(', '.join(f'`{item}`' for item in action['items']))} | "
            f"{cell(', '.join(action.get('requires', [])))} | {action.get('acceptance', '')} |"
        )
    lines += [
        "",
        "## Transitions",
        "",
        "| Id | Surface | From → To | Claim | Test |",
        "|---|---|---|---|---|",
    ]
    for claim in intent["transitions"]:
        move = f"{claim.get('from', '')} → {claim.get('to', '')}" if claim.get("from") else "—"
        lines.append(
            f"| {claim['id']} | {claim['surface']} | {cell(move)} | {cell(claim['claim'])} | "
            f"`{claim['test']['file']}` — {cell(claim['test']['name'])} |"
        )
    for title, key in (
        ("Invariants", "invariants"),
        ("Network claims", "network_claims"),
        ("Agent rules", "agent_rules"),
    ):
        lines += ["", f"## {title}", "", "| Id | Claim | Fails if | Test |", "|---|---|---|---|"]
        for claim in intent[key]:
            lines.append(
                f"| {claim['id']} | {cell(claim['claim'])} | {cell(claim['fails_if'])} | "
                f"`{claim['test']['file']}` — {cell(claim['test']['name'])} |"
            )
    lines += [
        "",
        "## Binding",
        "",
        "Every claim above carries an adjacent `@access:<ID>` tag on the named test. The",
        "checker fails on a claim with no tag, a tag with no claim, a renamed test, an",
        "undeclared route or tool, a stale rendered page, or a zero count. A test that did",
        "not run is not a pass.",
        "",
    ]
    return "\n".join(lines)


def check(root: Path = ROOT) -> tuple[int, list[str], dict[str, int]]:
    try:
        intent = load(root)
    except (OSError, json.JSONDecodeError) as exc:
        return 1, [f"cannot read {INTENT}: {exc}"], {}
    errors = validate(intent, root)
    count = counts(intent)
    page = root / PAGE
    if not page.is_file():
        errors.append(f"{PAGE}: page is missing; run make access-render")
    elif page.read_text(encoding="utf-8") != render(intent):
        errors.append(f"{PAGE}: page is stale; run make access-render")
    return (1 if errors else 0), errors, count


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="check the intent, bindings and page")
    parser.add_argument("--render", action="store_true", help="render the docs page")
    parser.add_argument("--write", action="store_true", help="write the rendered docs page")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    try:
        intent = load()
    except (OSError, json.JSONDecodeError) as exc:
        print(f"access-intent: cannot read {INTENT}: {exc}", file=sys.stderr)
        return 2
    if args.render:
        page = render(intent)
        if args.write:
            (ROOT / PAGE).write_text(page, encoding="utf-8")
        if not args.json:
            print(page)
        return 0
    code, errors, count = check()
    if args.json:
        print(
            json.dumps(
                {
                    "schema": "rhobuilder.access-intent-check/v1",
                    "ok": code == 0,
                    "counts": count,
                    "errors": errors,
                },
                indent=2,
            )
        )
    else:
        if code == 0:
            print(
                "access-intent: ok "
                f"({count['transitions']} transitions, {count['invariants']} invariants, "
                f"{count['actions']} actions, {count['tests']} tests)"
            )
        else:
            print("access-intent: fail", file=sys.stderr)
            for error in errors:
                print(f"  - {error}", file=sys.stderr)
    return code


if __name__ == "__main__":
    sys.exit(main())
