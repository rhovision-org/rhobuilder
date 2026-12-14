#!/usr/bin/env python3
"""Bounded executable model for rhobuilder's auth process calculus.

The model defines the observations a browser may receive and the transitions of the auth
processes. Named red-team traces and every short action sequence are checked against the
safety predicates in docs/src/auth-process-model.md. Real-boundary tests bind concrete
implementations to those observations and transitions.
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
ACTIONABLE = {
    "sign-in": "launch link or configured login",
    "host-refused": "open the configured address",
    "signed-out-json": "structured signed-out action",
    "busy-json": "retry after capacity frees",
}
FAILURES = set(ACTIONABLE)
AUTH_STATE = (
    "authenticated",
    "session_epoch",
    "instance_epoch",
    "cookie_epoch",
    "cookie_generation",
    "generation",
    "enabled",
    "running",
    "live_ws",
)


def fresh() -> dict:
    return {
        "registry_epoch": 1,
        "session_epoch": 1,
        "instance_epoch": 1,
        "generation": 1,
        "cookie_epoch": 1,
        "cookie_generation": 1,
        "launch_epoch": 1,
        "enabled": True,
        "running": True,
        "authenticated": False,
        "live_ws": False,
    }


def session_bound(state: dict) -> bool:
    return (
        state["enabled"]
        and state["running"]
        and state["session_epoch"] == state["registry_epoch"]
        and state["instance_epoch"] == state["registry_epoch"]
        and state["cookie_epoch"] == state["instance_epoch"]
        and state["cookie_generation"] == state["generation"]
    )


def bind_session(state: dict) -> dict:
    return {
        **state,
        "session_epoch": state["registry_epoch"],
        "cookie_epoch": state["instance_epoch"],
        "cookie_generation": state["generation"],
        "authenticated": True,
    }


def observe(action: dict, state: dict) -> tuple[str, dict]:
    op = action.get("op")
    if op == "navigate":
        if action.get("host", "studio.test") != "studio.test":
            return "host-refused", {**state, "authenticated": False}
        token = action.get("token")
        if token == "valid":
            if not state["enabled"] or not state["running"]:
                return "sign-in", {**state, "authenticated": False}
            bound = bind_session(state)
            if action.get("path") != "/":
                return "redirect-root", bound
            return "authenticated", bound
        if token == "bad" or action.get("auth", "none") != "valid":
            return "sign-in", {**state, "authenticated": False}
        if session_bound(state):
            return "authenticated", {**state, "authenticated": True}
        return "sign-in", {**state, "authenticated": False}
    if op == "login":
        if not state["enabled"] or state["instance_epoch"] != state["registry_epoch"]:
            return "signed-out-json", {**state, "authenticated": False}
        return "authenticated", bind_session({**state, "running": True})
    if op == "proxy":
        if not session_bound(state) or action.get("upstream") == 401:
            return "signed-out-json", {**state, "authenticated": False}
        return "authenticated", {**state, "authenticated": True}
    if op == "ws":
        if not session_bound(state) or action.get("upstream") == 401:
            return "signed-out-json", {
                **state,
                "authenticated": False,
                "live_ws": False,
            }
        return "authenticated", {**state, "authenticated": True, "live_ws": True}
    if op == "restart":
        if not state["enabled"] or state["session_epoch"] != state["registry_epoch"]:
            return "signed-out-json", {
                **state,
                "authenticated": False,
                "generation": state["generation"] + 1,
                "launch_epoch": state["launch_epoch"] + 1,
            }
        generation = state["generation"] + 1
        return "authenticated", {
            **bind_session(
                {
                    **state,
                    "generation": generation,
                    "launch_epoch": state["launch_epoch"] + 1,
                }
            ),
            "live_ws": False,
        }
    if op == "complete_reauth":
        generation = action.get("generation")
        if (
            generation != state["generation"]
            or not state["enabled"]
            or not state["running"]
            or state["session_epoch"] != state["registry_epoch"]
        ):
            return "signed-out-json", {**state, "authenticated": False}
        return "authenticated", {
            **state,
            "cookie_epoch": state["instance_epoch"],
            "cookie_generation": generation,
            "authenticated": True,
        }
    if op == "remove_readd":
        registry_epoch = state["registry_epoch"] + 2
        return "signed-out-json", {
            **state,
            "registry_epoch": registry_epoch,
            "instance_epoch": registry_epoch,
            "generation": state["generation"] + 1,
            "enabled": True,
            "running": True,
            "authenticated": False,
            "live_ws": False,
        }
    if op == "disable":
        return "signed-out-json", {
            **state,
            "registry_epoch": state["registry_epoch"] + 1,
            "enabled": False,
            "running": False,
            "authenticated": False,
            "live_ws": False,
        }
    if op == "presence_race":
        if not session_bound(state):
            return "signed-out-json", {**state, "authenticated": False}
        return "authenticated", {
            **state,
            "running": True,
            "authenticated": True,
        }
    if op == "expire":
        return "signed-out-json", {
            **state,
            "session_epoch": 0,
            "authenticated": False,
        }
    if op == "admit_throw":
        return "signed-out-json", {**state, "authenticated": False}
    if op == "busy":
        return "busy-json", state
    raise ValueError(f"unknown action {op!r}")


def check_predicates(action: dict, before: dict, after: dict, observation: str) -> None:
    """Assert the safety predicates named by the auth process model."""
    # NoRawAuthText
    assert observation in ALLOWED, (action, observation)
    assert RAW not in observation and "reopen the URL" not in observation
    # ActionableFailure
    if observation in FAILURES:
        assert observation in ACTIONABLE and ACTIONABLE[observation]
    # IdentityBinding: authenticated content always names the live principal/generation.
    if observation == "authenticated":
        assert after["authenticated"] and after["enabled"] and after["running"]
        assert after["session_epoch"] == after["registry_epoch"]
        assert after["instance_epoch"] == after["registry_epoch"]
        assert after["cookie_epoch"] == after["instance_epoch"]
        assert after["cookie_generation"] == after["generation"]
    op = action.get("op")
    # NoCrossPrincipal
    if op == "remove_readd":
        assert after["registry_epoch"] == before["registry_epoch"] + 2
        assert after["session_epoch"] != after["registry_epoch"]
        assert (
            after["cookie_epoch"] != after["instance_epoch"]
            or after["cookie_generation"] != after["generation"]
        )
        assert not after["authenticated"] and not observation == "authenticated"
    # ImmediateRevocation
    if op == "disable":
        assert not after["enabled"] and not after["running"]
    if op in {"disable", "remove_readd"}:
        assert not after["authenticated"] and not after["live_ws"]
        assert after["session_epoch"] != after["registry_epoch"]
    # RecoveryTerminates
    if op == "restart":
        assert observation in {"authenticated", "signed-out-json"}
        if observation == "authenticated":
            assert after["cookie_generation"] == after["generation"]
        assert after["cookie_generation"] == after["generation"] or not after["authenticated"]
    # StaleCompletionNoEffect
    if op == "complete_reauth" and (
        action.get("generation") != before["generation"]
        or not before["enabled"]
        or before["session_epoch"] != before["registry_epoch"]
    ):
        assert observation != "authenticated"
        for field in AUTH_STATE:
            if field != "authenticated":
                assert after[field] == before[field], (field, before[field], after[field])
    # Revocation and expiry cannot leave a browser authenticated.
    if observation in {"sign-in", "host-refused", "signed-out-json"}:
        assert not after["authenticated"]


def run_trace(actions: list[dict]) -> list[str]:
    state = fresh()
    observations = []
    for action in actions:
        observation, after = observe(action, state)
        check_predicates(action, state, after, observation)
        state = after
        observations.append(observation)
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
    # observation language and keeps all seven safety predicates.
    alphabet = [
        {"op": "navigate", "path": "/", "auth": "none"},
        {"op": "navigate", "path": "/index.html", "auth": "none"},
        {"op": "navigate", "path": "/index.html", "token": "valid"},
        {"op": "navigate", "path": "/", "token": "bad"},
        {"op": "proxy", "upstream": 401, "attempts": 2},
        {"op": "ws", "upstream": 401},
        {"op": "restart"},
        {"op": "complete_reauth", "generation": 1},
        {"op": "remove_readd"},
        {"op": "disable"},
        {"op": "presence_race"},
        {"op": "login"},
        {"op": "expire"},
        {"op": "admit_throw"},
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
        "predicates": 7,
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
            f"{summary['allowed']} allowed observations, {summary['predicates']} predicates"
        )
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
