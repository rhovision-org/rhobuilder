from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import check_formal_example  # noqa: E402


class FormalExampleAssemblyTests(unittest.TestCase):
    def test_example_overlays_the_scaffold_layout(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            target = Path(temporary)
            check_formal_example.assemble(target)
            self.assertTrue((target / "spec/lean/__App__/Dispute.lean").is_file())
            self.assertTrue((target / "spec/lean/__App__/Basic.lean").is_file())
            self.assertTrue((target / "spec/lean/RhoApp/Basic.lean").is_file())
            self.assertTrue((target / "spec/flows/core.yaml").is_file())
            model = (target / "spec/lean/__App__/Dispute.lean").read_text(encoding="utf-8")
            self.assertIn("theorem voteOnce", model)
            self.assertIn("theorem settleConserves", model)

    def test_example_declares_the_claimed_theorem(self) -> None:
        example = check_formal_example.EXAMPLE
        flows = (check_formal_example.ROOT / example / "spec/flows/core.yaml").read_text(
            encoding="utf-8"
        )
        model = (check_formal_example.ROOT / example / "spec/lean/__App__/Dispute.lean").read_text(
            encoding="utf-8"
        )
        self.assertIn('"lean": "voteOnce"', flows)
        self.assertIn("theorem voteOnce", model)


if __name__ == "__main__":
    unittest.main()
