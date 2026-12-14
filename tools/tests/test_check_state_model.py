from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import check_state_model as checker  # noqa: E402


class StateModelFixtureTests(unittest.TestCase):
    def tree(self) -> tempfile.TemporaryDirectory:
        root = tempfile.TemporaryDirectory()
        base = Path(root.name)
        (base / "state").mkdir()
        (base / "docs/src").mkdir(parents=True)
        (base / "src").mkdir()
        (base / "deploy/public-hosting/test").mkdir(parents=True)
        (base / "agents/deepseek/ui/test").mkdir(parents=True)
        clause = {
            "id": "SM-TEST-001",
            "kind": "invariant",
            "status": "implemented",
            "owners": [{"file": "src/owner.js", "symbol": "owner"}],
            "tests": [{"file": "deploy/public-hosting/test/x.test.mjs", "name": "does it"}],
            "counterexample": "removing the guard fails the bound test",
        }
        registry = {
            "schema": "rhobuilder.state-model/v1",
            "clauses": [clause],
            "cells": [{
                "name": "test cell",
                "file": "src/owner.js",
                "symbol": "owner",
                "owner": "test",
                "lifetime": "process",
                "reset": "restart",
            }],
        }
        (base / "state/registry.json").write_text(json.dumps(registry), encoding="utf-8")
        (base / "docs/src/state-model.md").write_text("| SM-TEST-001 | rule |\n", encoding="utf-8")
        (base / "docs/src/auth-process-model.md").write_text("# auth\n", encoding="utf-8")
        (base / "src/owner.js").write_text(
            "// @state:SM-TEST-001\nfunction owner() {}\n", encoding="utf-8"
        )
        (base / "deploy/public-hosting/test/x.test.mjs").write_text(
            "// @state:SM-TEST-001\ntest('does it', () => {});\n", encoding="utf-8"
        )
        self.patch(base)
        return root

    def patch(self, base: Path) -> None:
        for target, value in (
            ("ROOT", base),
            ("REGISTRY", base / "state/registry.json"),
            ("DOCS", [base / "docs/src/state-model.md", base / "docs/src/auth-process-model.md"]),
        ):
            patcher = mock.patch.object(checker, target, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_matching_fixture_passes(self) -> None:
        with self.tree() as root:
            errors, summary = checker.check()
        self.assertEqual(errors, [])
        self.assertEqual(summary["implemented"], 1)

    def test_missing_source_tag_fails(self) -> None:
        with self.tree() as root:
            (Path(root) / "src/owner.js").write_text("function owner() {}\n", encoding="utf-8")
            errors, _ = checker.check()
        self.assertTrue(any("no @state source annotation" in error for error in errors))

    def test_missing_counterexample_fails(self) -> None:
        with self.tree() as root:
            path = Path(root) / "state/registry.json"
            data = json.loads(path.read_text(encoding="utf-8"))
            data["clauses"][0].pop("counterexample")
            path.write_text(json.dumps(data), encoding="utf-8")
            errors, _ = checker.check()
        self.assertTrue(any("no counterexample" in error for error in errors))

    def test_test_tag_mismatch_fails(self) -> None:
        with self.tree() as root:
            (Path(root) / "deploy/public-hosting/test/x.test.mjs").write_text(
                "// @state:SM-TEST-001\ntest('renamed', () => {});\n", encoding="utf-8"
            )
            errors, _ = checker.check()
        self.assertTrue(any("does not carry" in error or "has no @state tag" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
