from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import check_stages  # noqa: E402


class StageCopyTests(unittest.TestCase):
    def test_repository_copies_match(self) -> None:
        self.assertEqual(check_stages.check(), [])

    def test_a_changed_requirement_is_detected(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "crates/rhobuilder-core/src").mkdir(parents=True)
            (root / "templates/dapp/common").mkdir(parents=True)
            source = check_stages.ROOT / check_stages.STAGE_RS
            (root / check_stages.STAGE_RS).write_text(source.read_text(encoding="utf-8"), encoding="utf-8")
            for relative in check_stages.COPIES:
                target = root / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                text = (check_stages.ROOT / relative).read_text(encoding="utf-8")
                target.write_text(text, encoding="utf-8")
            target = root / "stages.toml"
            target.write_text(
                target.read_text(encoding="utf-8").replace("review.mvp.current", "review.mvp.changed"),
                encoding="utf-8",
            )
            errors = check_stages.check(root)
        self.assertTrue(any("stages.toml" in error and "does not match" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
