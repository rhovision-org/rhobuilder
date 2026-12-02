from __future__ import annotations

import contextlib
import io
import json
import sys
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import gate_sync  # noqa: E402


class GateSyncTests(unittest.TestCase):
    def test_json_check_writes_only_json_to_stdout(self) -> None:
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            code = gate_sync.main(["--check", "--json"])
        report = json.loads(output.getvalue())
        self.assertEqual(code, 0)
        self.assertTrue(report["ok"])
        self.assertEqual(report["action"], "check")
        self.assertEqual(report["errors"], [])

    def test_write_and_check_together_are_refused(self) -> None:
        with contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                gate_sync.main(["--write", "--check"])

    def test_check_returns_a_code_and_error_list(self) -> None:
        code, errors = gate_sync.check()
        self.assertIn(code, (0, 1))
        self.assertIsInstance(errors, list)
        self.assertEqual(code == 0, errors == [])


if __name__ == "__main__":
    unittest.main()
