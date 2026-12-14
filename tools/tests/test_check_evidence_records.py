from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import check_evidence_records as check  # noqa: E402


class EvidenceRecordTests(unittest.TestCase):
    def tree(self) -> tempfile.TemporaryDirectory:
        root = tempfile.TemporaryDirectory()
        base = Path(root.name)
        (base / "docs/src/evidence").mkdir(parents=True)
        (base / "spec").mkdir()
        (base / "docs/src/evidence.md").write_text(
            "Evidence is not authority. The live check is `baseline verify --deep`.\n",
            encoding="utf-8",
        )
        (base / "spec/sources.json").write_text(
            json.dumps({
                "documents": [{"pattern": "docs/src/evidence/*.json", "role": "evidence"}]
            }),
            encoding="utf-8",
        )
        (base / "docs/src/evidence/p5.json").write_text(
            json.dumps({
                "schema": "rhobuilder.p5-evidence/v1",
                "recordedAt": "2026-11-25T17:42:55Z",
                "authority": "historical-record",
            }),
            encoding="utf-8",
        )
        return root

    def test_repository_records_pass(self) -> None:
        self.assertEqual(check.check(), [])

    def test_missing_authority_marker_fails(self) -> None:
        with self.tree() as root:
            path = Path(root) / "docs/src/evidence/p5.json"
            data = json.loads(path.read_text(encoding="utf-8"))
            data.pop("authority")
            path.write_text(json.dumps(data), encoding="utf-8")
            errors = check.check(Path(root))
        self.assertTrue(any("authority must be historical-record" in error for error in errors))

    def test_missing_not_authority_statement_fails(self) -> None:
        with self.tree() as root:
            (Path(root) / "docs/src/evidence.md").write_text("Evidence is verification.\n", encoding="utf-8")
            errors = check.check(Path(root))
        self.assertTrue(any("not authority" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
