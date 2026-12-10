#!/usr/bin/env python3
"""Check the agent boundary rules that used to be prose only.

The rules live in `access/intent.json` under `agent_rules` and are bound to tests by the
access-intent checker. This checker enforces the code side: the generated AGENTS.md anchors,
the plugin/MCP tool surfaces, the template signing allowlist, and the `not_run` exit code.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INTENT = Path("access/intent.json")
PLUGIN = Path("agents/deepseek/plugin/index.js")
MCP = Path("mcp/server.mjs")
RUN_SUITES = Path("templates/dapp/common/harness/run_suites.py")
TEMPLATE_SRC = Path("templates/dapp/full/web/src")


def load_rules(root: Path) -> dict[str, dict]:
    document = json.loads((root / INTENT).read_text(encoding="utf-8"))
    return {rule["id"]: rule for rule in document.get("agent_rules", [])}


def tool_names(path: Path) -> list[str]:
    text = path.read_text(encoding="utf-8", errors="replace")
    return [
        re.search(r"rhobuilder_[a-z0-9_]+", match).group(0)
        for match in re.findall(r"name:\s*['\"]rhobuilder_[a-z0-9_]+['\"]", text)
    ]


def strip_comments(text: str) -> str:
    text = re.sub(r"/\*[\s\S]*?\*/", "", text)
    return re.sub(r"//.*$", "", text, flags=re.MULTILINE)


def template_code(root: Path) -> str:
    sources: list[str] = []
    for path in sorted((root / TEMPLATE_SRC).rglob("*")):
        if path.suffix not in (".ts", ".tsx") or ".test." in path.name:
            continue
        sources.append(strip_comments(path.read_text(encoding="utf-8", errors="replace")))
    return "\n".join(sources)


def check_run_suites(root: Path) -> list[str]:
    errors: list[str] = []
    script = root / RUN_SUITES
    if not script.is_file():
        return [f"{RUN_SUITES}: missing"]
    env = dict(os.environ)
    env.pop("RHOBUILDER_DEVNET", None)
    env["RHOBUILDER_NODE"] = "http://127.0.0.1:1"
    try:
        result = subprocess.run(
            [sys.executable, str(script)],
            cwd=str(root / "templates/dapp/common"),
            env=env,
            capture_output=True,
            text=True,
            timeout=30,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return [f"{RUN_SUITES}: could not run: {exc}"]
    output = result.stdout + result.stderr
    if result.returncode != 2:
        errors.append(f"{RUN_SUITES}: expected exit 2 without RHOBUILDER_DEVNET, got {result.returncode}")
    if "not_run" not in output:
        errors.append(f"{RUN_SUITES}: expected not_run output")
    if "RHOBUILDER_DEVNET" not in output:
        errors.append(
            f"{RUN_SUITES}: not_run must name the missing RHOBUILDER_DEVNET opt-in, "
            f"not merely an unreachable node: {output.strip()[:200]}"
        )
    return errors


def check(root: Path = ROOT) -> tuple[int, list[str]]:
    errors: list[str] = []
    try:
        rules = load_rules(root)
    except (OSError, json.JSONDecodeError) as exc:
        return 1, [f"cannot read {INTENT}: {exc}"]

    agents = rules.get("R-AGENTS")
    if agents:
        path = root / agents.get("file", "")
        if not path.is_file():
            errors.append(f"R-AGENTS: file is missing: {agents.get('file')}")
        else:
            text = path.read_text(encoding="utf-8", errors="replace")
            for anchor in agents.get("contains", []):
                if anchor not in text:
                    errors.append(f"R-AGENTS: {agents['file']} is missing anchor {anchor!r}")
    else:
        errors.append("R-AGENTS: rule is missing")

    for rule_id, path in (("R-PLUGIN", PLUGIN), ("R-MCP", MCP)):
        rule = rules.get(rule_id)
        if not rule:
            errors.append(f"{rule_id}: rule is missing")
            continue
        if not (root / path).is_file():
            errors.append(f"{rule_id}: {path} is missing")
            continue
        forbidden = rule.get("forbidden", [])
        for name in tool_names(root / path):
            tokens = set(name.lower().split("_"))
            for word in forbidden:
                if word.lower() in tokens:
                    errors.append(f"{rule_id}: {path} exposes forbidden tool {name}")
                    break

    template = rules.get("R-TEMPLATE")
    if template:
        code = template_code(root)
        for forbidden in template.get("forbidden", []):
            if forbidden in code:
                errors.append(f"R-TEMPLATE: template source contains {forbidden!r}")
        if not code.strip():
            errors.append("R-TEMPLATE: no template source was found; a check that did not run is not a pass")
    else:
        errors.append("R-TEMPLATE: rule is missing")

    if rules.get("R-NOTRUN"):
        errors.extend(check_run_suites(root))
    else:
        errors.append("R-NOTRUN: rule is missing")

    return (1 if errors else 0), errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="check the agent rules")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    code, errors = check()
    if args.json:
        print(
            json.dumps(
                {
                    "schema": "rhobuilder.agent-rules-check/v1",
                    "ok": code == 0,
                    "errors": errors,
                },
                indent=2,
            )
        )
    elif code == 0:
        print("agent-rules: ok")
    else:
        print("agent-rules: fail", file=sys.stderr)
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
    return code


if __name__ == "__main__":
    sys.exit(main())
