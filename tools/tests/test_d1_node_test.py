from __future__ import annotations

import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import d1_node_test  # noqa: E402


class D1NodeTestTests(unittest.TestCase):
    def test_not_run_without_the_node_environment(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True):
            output = io.StringIO()
            with redirect_stdout(output):
                code = d1_node_test.main()
        report = json.loads(output.getvalue())
        self.assertEqual(code, 2)
        self.assertEqual(report["status"], "not_run")

    def test_write_profile_uses_the_observed_genesis(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            registry = Path(directory)
            networks = registry / "networks"
            networks.mkdir()
            (networks / "devnet.json").write_text(
                json.dumps({"network": "devnet", "roots": {}}), encoding="utf-8"
            )
            observed = {
                "endpoint": "http://127.0.0.1:40403",
                "networkId": "d1-test",
                "shardId": "/root",
                "genesisBlockHash": "ab" * 32,
                "nodeVersion": "rholo node d1",
            }
            d1_node_test.write_profile(registry, observed)
            profile = json.loads((networks / "devnet.json").read_text(encoding="utf-8"))
            self.assertEqual(profile["genesisBlockHash"], "ab" * 32)
            self.assertEqual(profile["endpoint"], observed["endpoint"])
            self.assertEqual(profile["deploy"], "allowed")

            d1_node_test.write_profile(registry, observed, genesis=d1_node_test.ZERO)
            profile = json.loads((networks / "devnet.json").read_text(encoding="utf-8"))
            self.assertEqual(profile["genesisBlockHash"], d1_node_test.ZERO)


if __name__ == "__main__":
    unittest.main()
