from __future__ import annotations

import sys
import unittest
from pathlib import Path

GATES = Path(__file__).resolve().parent.parent.parent / "gates"
sys.path.insert(0, str(GATES))

import check_obligations  # noqa: E402


class CheckObligationsTests(unittest.TestCase):
    def test_a_comment_only_theorem_is_not_a_declaration(self) -> None:
        text = check_obligations.strip_comments(
            "-- theorem fake : True := by trivial\n"
            "/- theorem hidden : True := by trivial -/\n"
        )
        self.assertIsNone(check_obligations.declaration(text, "fake"))
        self.assertIsNone(check_obligations.declaration(text, "hidden"))

    def test_a_vacuous_theorem_is_visible(self) -> None:
        found = check_obligations.declaration(
            "theorem fake : True := by trivial\n", "fake"
        )
        self.assertEqual(found, ("True", "by trivial"))

    def test_a_statement_mentions_a_predicate(self) -> None:
        found = check_obligations.declaration(
            "theorem voteOnce (d : Dispute) : CanVote d \"p\" → False := by\n"
            "  intro h\n",
            "voteOnce",
        )
        self.assertIsNotNone(found)
        statement, _ = found
        self.assertTrue(check_obligations.mentions(statement, "CanVote"))
        self.assertFalse(check_obligations.mentions(statement, "Conserved"))


if __name__ == "__main__":
    unittest.main()
