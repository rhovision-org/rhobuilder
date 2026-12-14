from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import check_rhoapp_axioms as check  # noqa: E402


class RhoAppAxiomTests(unittest.TestCase):
    def test_expected_theorems_are_read_from_audit(self) -> None:
        text = "#print axioms RhoApp.a\n#print axioms RhoApp.b\n"
        self.assertEqual(check.expected_theorems(text), ["RhoApp.a", "RhoApp.b"])

    def test_allowed_axioms_pass(self) -> None:
        output = "'RhoApp.a' depends on axioms: [propext, Quot.sound]\n"
        self.assertEqual(check.audit(output, ["RhoApp.a"]), [])

    def test_sorry_and_unexpected_axioms_fail(self) -> None:
        output = "'RhoApp.a' depends on axioms: [sorryAx, Classical.choice]\n"
        errors = check.audit(output, ["RhoApp.a"])
        self.assertTrue(any("sorryAx" in error for error in errors))
        self.assertTrue(any("unexpected axioms" in error for error in errors))

    def test_missing_declared_theorem_fails(self) -> None:
        output = "'RhoApp.a' depends on axioms: [propext]\n"
        errors = check.audit(output, ["RhoApp.a", "RhoApp.b"])
        self.assertTrue(any("RhoApp.b" in error and "not printed" in error for error in errors))

    def test_empty_output_fails(self) -> None:
        self.assertEqual(check.audit("", ["RhoApp.a"]), ["no `#print axioms` output; the audit did not run"])


if __name__ == "__main__":
    unittest.main()
