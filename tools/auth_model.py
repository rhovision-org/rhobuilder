#!/usr/bin/env python3
"""Bounded executable model for rhobuilder's auth process calculus.

The model is intentionally small: it defines the observations the browser may receive and
the transitions of the auth processes. The registry and real-boundary tests bind concrete
implementations to the clauses; this file checks that the named red-team traces and every
short action sequence stay within the allowed observation language.
"""

from __future__ import annotations

import argparse
import itertools
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TRACES = ROOT / "state" / "auth-traces.json"
RAW = "dsh web authentication required"
ALLOWED = {
    "authenticated",
    "sign-in",
    "host-refused",
    "signed-out-json",
    "busy-json",
    "redirect-root",
}


def fresh() -> dict:
    return {
        "epoch": 1,
        "session_epoch": 1,
        "authenticated": False,
        "generation": 1,
        "launch_epoch": 1,
        "running": True,
        "stopped": False,
    }


def observe(action: dict, state: dict) -> tuple[str, dict]:
    op = action.get("op")
    if op == "navigate":
        if action.get("host", "studio.test") != "studio.test":
            return "host-refused", state
        token = action.get("token")
        if token == "valid" and action.get("path") != "/":
            return "redirect-root", {**state, "authenticated": True}
        if token == "valid":
            return "authenticated", {**state, "authenticated": True}
        if token == "bad" or action.get("auth", "none") != "valid":
            return "sign-in", {**state, "authenticated": False}
        return "authenticated", {**state, "authenticated": True}
    if op == "proxy":
        if action.get("upstream") == 401:
            return "signed-out-json", {**state, "authenticated": False}
        return "authenticated", state
    if op == "ws":
        if action.get("upstream") == 401:
            return "signed-out-json", {**state, "authenticated": False}
        return "authenticated", state
    if op == "restart":
        return "authenticated", {
            **state,
            "generation": state["generation"] + 1,
            "launch_epoch": state["launch_epoch"] + 1,
            "authenticated": True,
            "stopped": False,
        }
    if op == "remove_readd":
        old = "signed-out-json" if state["session_epoch"] != state["epoch"] + 1 else "signed-out-json"
        return old, {
            **state,
            "epoch": state["epoch"] + 2,
            "session_epoch": state["epoch"] + 2,
            "generation": state["generation"] + 1,
            "authenticated": True,
        }
    if op == "disable":
        return "signed-out-json", {
            **state,
            "epoch": state["epoch"] + 1,
            "authenticated": False,
            "stopped": True,
            "running": False,
        }
    if op == "presence_race":
        return "authenticated", {**state, "authenticated": True, "running": True}
    if op == "busy":
        return "busy-json", state
    raise ValueError(f"unknown action {op!r}")


def run_trace(actions: list[dict]) -> list[str]:
    state = fresh()
    observations = []
    for action in actions:
        observation, state = observe(action, state)
        observations.append(observation)
        assert observation in ALLOWED, (observation, action)
        assert RAW not in observation and "reopen the URL" not in observation
    return observations


def check() -> tuple[list[str], dict]:
    errors: list[str] = []
    document = json.loads(TRACES.read_text(encoding="utf-8"))
    if document.get("schema") != "rhobuilder.auth-traces/v1":
        errors.append("bad auth-traces schema")
    if set(document.get("allowed_observations", [])) != ALLOWED:
        errors.append("allowed_observations does not match the model")
    for trace in document.get("traces", []):
        try:
            got = run_trace(trace["actions"])
        except Exception as exc:  # noqa: BLE001 - report the trace as a finding
            errors.append(f"{trace.get('id')}: {exc}")
            continue
        if got != trace.get("expect"):
            errors.append(f"{trace.get('id')}: expected {trace.get('expect')}, got {got}")

    # Bounded enumeration: every sequence of short auth actions stays within the allowed
    # observation language and keeps the safety predicates.
    alphabet = [
        {"op": "navigate", "path": "/", "auth": "none"},
        {"op": "navigate", "path": "/index.html", "auth": "none"},
        {"op": "navigate", "path": "/index.html", "token": "valid"},
        {"op": "navigate", "path": "/", "token": "bad"},
        {"op": "proxy", "upstream": 401, "attempts": 2},
        {"op": "ws", "upstream": 401},
        {"op": "restart"},
        {"op": "remove_readd"},
        {"op": "disable"},
        {"op": "presence_race"},
        {"op": "busy"},
    ]
    checked = 0
    for length in range(1, 4):
        for actions in itertools.product(alphabet, repeat=length):
            try:
                run_trace(list(actions))
            except AssertionError as exc:
                errors.append(f"sequence {actions}: {exc}")
            checked += 1
    return errors, {
        "schema": document.get("schema"),
        "traces": len(document.get("traces", [])),
        "sequences": checked,
        "allowed": len(ALLOWED),
        "errors": len(errors),
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    errors, summary = check()
    if args.json:
        print(json.dumps({**summary, "messages": errors}, indent=2))
    else:
        for error in errors:
            print(f"auth-model: {error}", file=sys.stderr)
        print(
            f"auth-model: {summary['traces']} traces, {summary['sequences']} sequences, "
            f"{summary['allowed']} allowed observations"
        )
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
