#!/usr/bin/env python3
"""Verify the readable stages.toml copies match the compiled Rust stage table."""

from __future__ import annotations

import argparse
import re
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STAGE_RS = Path("crates/rhobuilder-core/src/stage.rs")
COPIES = (Path("stages.toml"), Path("templates/dapp/common/stages.toml"))
BLOCK = re.compile(r'StageDefinition\s*\{([^{}]*name:\s*"[^{}]*)\}', re.S)


def rust_stages(text: str) -> list[dict]:
    stages = []
    for block in BLOCK.findall(text):
        name = re.search(r'name:\s*"([^"]+)"', block)
        order = re.search(r"order:\s*(\d+)", block)
        label = re.search(r'label:\s*"([^"]+)"', block)
        requirements = re.search(r"requirements:\s*&\[(.*?)\]", block, re.S)
        waivers = re.search(r'waivers:\s*"([^"]+)"', block)
        if not all((name, order, label, requirements, waivers)):
            raise ValueError("cannot parse StageDefinition block")
        stages.append(
            {
                "name": name.group(1),
                "order": int(order.group(1)),
                "label": label.group(1),
                "requirements": re.findall(r'"([^"]+)"', requirements.group(1)),
                "waivers": waivers.group(1),
            }
        )
    if not stages:
        raise ValueError("no StageDefinition entries")
    return stages


def toml_stages(path: Path) -> list[dict]:
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    if data.get("schema") != "rhobuilder.stages/v1":
        raise ValueError("bad stages schema")
    stages = data.get("stages")
    if not isinstance(stages, dict):
        raise ValueError("missing [stages]")
    return [{"name": name, **row} for name, row in stages.items()]


def check(root: Path = ROOT) -> list[str]:
    errors: list[str] = []
    try:
        expected = rust_stages((root / STAGE_RS).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return [f"stage.rs: {exc}"]
    for relative in COPIES:
        path = root / relative
        try:
            actual = toml_stages(path)
        except (OSError, tomllib.TOMLDecodeError, ValueError) as exc:
            errors.append(f"{relative}: {exc}")
            continue
        if actual != expected:
            errors.append(f"{relative}: does not match the compiled STAGES table")
    return errors


def main() -> int:
    errors = check()
    if errors:
        print("stages-check: failed", file=sys.stderr)
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
        return 1
    print("stages-check: ok (2 readable copies match stage.rs)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
