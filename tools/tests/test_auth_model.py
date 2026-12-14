from __future__ import annotations

import sys
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import auth_model  # noqa: E402


class AuthModelPredicateTests(unittest.TestCase):
    def assert_predicate_fails(self, action: dict, before: dict, after: dict, obs: str) -> None:
        with self.assertRaises(AssertionError):
            auth_model.check_predicates(action, before, after, obs)

    def test_named_traces_and_sequences_pass(self) -> None:
        errors, summary = auth_model.check()
        self.assertEqual(errors, [])
        self.assertEqual(summary["predicates"], 7)
        self.assertGreaterEqual(summary["traces"], 15)

    def test_raw_auth_text_is_rejected(self) -> None:
        state = auth_model.fresh()
        self.assert_predicate_fails({"op": "navigate"}, state, state, auth_model.RAW)

    def test_identity_binding_rejects_a_stale_session_epoch(self) -> None:
        state = auth_model.fresh()
        after = {**state, "authenticated": True, "session_epoch": 0}
        self.assert_predicate_fails({"op": "navigate"}, state, after, "authenticated")

    def test_cross_principal_reuse_is_rejected(self) -> None:
        state = {**auth_model.fresh(), "authenticated": True}
        after = {
            **state,
            "registry_epoch": 3,
            "instance_epoch": 3,
            "generation": 2,
            "authenticated": True,
        }
        self.assert_predicate_fails({"op": "remove_readd"}, state, after, "signed-out-json")

    def test_revocation_must_stop_the_instance_and_socket(self) -> None:
        state = {**auth_model.fresh(), "live_ws": True}
        after = {**state, "enabled": False, "running": True, "live_ws": True}
        self.assert_predicate_fails({"op": "disable"}, state, after, "signed-out-json")

    def test_stale_completion_must_not_change_authority_state(self) -> None:
        before = {**auth_model.fresh(), "generation": 2}
        after = {**before, "cookie_generation": 2}
        self.assert_predicate_fails(
            {"op": "complete_reauth", "generation": 1}, before, after, "signed-out-json"
        )

    def test_restart_recovery_must_bind_the_new_cookie_generation(self) -> None:
        before = auth_model.fresh()
        after = {**before, "generation": 2, "authenticated": True}
        self.assert_predicate_fails({"op": "restart"}, before, after, "authenticated")


if __name__ == "__main__":
    unittest.main()
