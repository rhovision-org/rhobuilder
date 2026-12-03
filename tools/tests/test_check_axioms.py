from __future__ import annotations

import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

GATES = Path(__file__).resolve().parent.parent.parent / "gates"
sys.path.insert(0, str(GATES))

import check_axioms  # noqa: E402


class CheckAxiomsTests(unittest.TestCase):
    def project(self, theorem: str = "voteOnce") -> tempfile.TemporaryDirectory:
        directory = tempfile.TemporaryDirectory()
        flows = Path(directory.name) / "spec" / "flows"
        flows.mkdir(parents=True)
        (flows / "core.yaml").write_text(
            json.dumps(
                {
                    "components": [
                        {
                            "id": "panel",
                            "arms": ["recordVerdict"],
                            "lean_status": "proved-model",
                            "lean": theorem,
                        }
                    ]
                }
            ),
            encoding="utf-8",
        )
        return directory

    def run_main(self, project: str, axioms: str) -> tuple[int, str]:
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            code = check_axioms.main(["--project", project, "--axioms", axioms])
        return code, output.getvalue()

    def test_qualified_output_matches_an_unqualified_claim(self) -> None:
        parsed = check_axioms.parse_axioms(
            "info: ./App/Audit.lean:9:0: 'App.voteOnce' depends on axioms: [propext]\n"
            "info: './App/Audit.lean:10:0: 'App.other' does not depend on any axioms\n"
        )
        self.assertEqual(parsed["App.voteOnce"], {"propext"})
        self.assertTrue(check_axioms.printed(parsed, "voteOnce"))

    def test_sorry_ax_is_rejected(self) -> None:
        with self.project() as project:
            with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as handle:
                handle.write("'App.voteOnce' depends on axioms: [sorryAx]\n")
                axioms = handle.name
            code, output = self.run_main(project, axioms)
            Path(axioms).unlink()
        self.assertEqual(code, 1)
        self.assertIn("sorryAx", output)

    def test_a_claimed_theorem_must_be_printed(self) -> None:
        with self.project("voteOnce") as project:
            with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as handle:
                handle.write("'App.other' does not depend on any axioms\n")
                axioms = handle.name
            code, output = self.run_main(project, axioms)
            Path(axioms).unlink()
        self.assertEqual(code, 1)
        self.assertIn("claimed but not printed", output)

    def test_allowed_axioms_pass(self) -> None:
        with self.project() as project:
            with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as handle:
                handle.write(
                    "'App.voteOnce' depends on axioms: [propext, Quot.sound]\n"
                )
                axioms = handle.name
            code, output = self.run_main(project, axioms)
            Path(axioms).unlink()
        self.assertEqual(code, 0, output)


if __name__ == "__main__":
    unittest.main()
