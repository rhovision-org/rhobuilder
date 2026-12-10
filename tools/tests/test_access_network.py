from __future__ import annotations

import sys
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import access_network  # noqa: E402

ROOT = TOOLS.parent


class AccessNetworkTests(unittest.TestCase):
    # @access:N-NOTRUN-1
    # @access:I-NOTRUN-1
    def test_an_unreachable_node_reports_not_run_and_exits_2(self) -> None:
        code, payload = access_network.live(
            ROOT,
            environ={
                "RHOBUILDER_NETWORK_OPT_IN": "1",
                "RHOBUILDER_NODE": "http://127.0.0.1:1",
            },
            timeout=0.5,
        )
        self.assertEqual(code, 2)
        self.assertEqual(payload["status"], "not_run")
        self.assertFalse(payload["ok"])

    def test_without_the_opt_in_the_live_probe_is_not_run(self) -> None:
        code, payload = access_network.live(ROOT, environ={}, timeout=0.5)
        self.assertEqual(code, 2)
        self.assertEqual(payload["status"], "not_run")
        self.assertIn("RHOBUILDER_NETWORK_OPT_IN", payload["reason"])

    # @access:R-NETWORK
    def test_the_network_harness_passes_in_fake_mode_and_returns_not_run_when_live_targets_are_unreachable(
        self,
    ) -> None:
        code, payload = access_network.fake(ROOT)
        self.assertEqual(code, 0, payload.get("errors"))
        self.assertEqual(payload["status"], "pass")
        self.assertEqual(len(payload["results"]), 3)

        code, payload = access_network.live(
            ROOT,
            environ={
                "RHOBUILDER_NETWORK_OPT_IN": "1",
                "RHOBUILDER_NODE": "http://127.0.0.1:1",
            },
            timeout=0.5,
        )
        self.assertEqual(code, 2)
        self.assertEqual(payload["status"], "not_run")
