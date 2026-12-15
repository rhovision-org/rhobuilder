from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import check_spec_coverage as coverage  # noqa: E402


class SpecCoverageTests(unittest.TestCase):
    def tree(self) -> tempfile.TemporaryDirectory:
        root = tempfile.TemporaryDirectory()
        base = Path(root.name)
        (base / "spec").mkdir()
        (base / "docs/src").mkdir(parents=True)
        (base / "src").mkdir()
        (base / "tests").mkdir()
        (base / ".github/workflows").mkdir(parents=True)
        (base / "docs/src/spec.md").write_text(
            "# Spec\n\n<!-- spec:IF-A -->\nThe example must run.\n", encoding="utf-8"
        )
        (base / "src/example.js").write_text("export function run() {}\n", encoding="utf-8")
        (base / "tests/example.test.mjs").write_text(
            "test('works', () => {});\n", encoding="utf-8"
        )
        (base / "Makefile").write_text("unit-check:\n\t@true\n", encoding="utf-8")
        (base / ".github/workflows/ci.yml").write_text(
            "jobs:\n  unit:\n    runs-on: ubuntu-latest\n", encoding="utf-8"
        )
        sources = {
            "schema": "rhobuilder.spec-sources/v1",
            "documents": [
                {"pattern": "docs/src/spec.md", "role": "normative", "domains": ["interfaces"]},
                {"pattern": "docs/src/spec-coverage.md", "role": "generated", "generator": "tools/check_spec_coverage.py"},
            ],
            "code_surfaces": [
                {"pattern": "spec/**", "language": "json", "domains": ["interfaces"]},
                {"pattern": "src/**", "language": "javascript", "domains": ["interfaces"]},
                {"pattern": "tests/**", "language": "javascript", "domains": ["interfaces"]},
                {"pattern": "Makefile", "language": "make", "domains": ["interfaces"]},
                {"pattern": ".github/**", "language": "yaml", "domains": ["interfaces"]},
            ],
            "exclusions": [],
        }
        checks = {
            "schema": "rhobuilder.spec-checks/v1",
            "checks": [{"id": "unit", "make": "unit-check", "ci": "unit", "kind": "test"}],
        }
        interfaces = {
            "schema": "rhobuilder.spec-ledger/v1",
            "domain": "interfaces",
            "claims": [
                {
                    "id": "IF-A",
                    "norm": {"file": "docs/src/spec.md", "marker": "IF-A"},
                    "owners": [{"file": "src/example.js", "symbol": "run"}],
                    "tests": [{"file": "tests/example.test.mjs", "name": "works"}],
                    "checks": ["unit"],
                }
            ],
        }
        protocols = {"schema": "rhobuilder.spec-ledger/v1", "domain": "protocols", "claims": []}
        security = {"schema": "rhobuilder.spec-ledger/v1", "domain": "security", "claims": []}
        for name, value in (
            ("sources.json", sources),
            ("checks.json", checks),
            ("interfaces.json", interfaces),
            ("protocols.json", protocols),
            ("security.json", security),
        ):
            (base / "spec" / name).write_text(json.dumps(value, indent=2), encoding="utf-8")
        self.write_page(base)
        return root

    def write_page(self, base: Path) -> None:
        for _ in range(2):
            page, _ = coverage.report(base)
            (base / "docs/src/spec-coverage.md").write_text(page, encoding="utf-8")

    def test_matching_tree_passes(self) -> None:
        with self.tree() as root:
            code, errors, counts = coverage.check(Path(root))
        self.assertEqual(code, 0, errors)
        self.assertEqual(counts["claims"], 1)

    def test_missing_marker_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "docs/src/spec.md").write_text("# Spec\n", encoding="utf-8")
            self.write_page(base)
            code, errors, _ = coverage.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("marker IF-A" in error for error in errors))

    def test_unclassified_file_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "notes.txt").write_text("unclassified\n", encoding="utf-8")
            self.write_page(base)
            code, errors, _ = coverage.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("notes.txt" in error and "not classified" in error for error in errors))

    def test_unknown_check_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            path = base / "spec/interfaces.json"
            data = json.loads(path.read_text(encoding="utf-8"))
            data["claims"][0]["checks"] = ["missing-check"]
            path.write_text(json.dumps(data), encoding="utf-8")
            self.write_page(base)
            code, errors, _ = coverage.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("unknown check id missing-check" in error for error in errors))

    def test_missing_test_declaration_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "tests/example.test.mjs").write_text("test('renamed', () => {});\n", encoding="utf-8")
            self.write_page(base)
            code, errors, _ = coverage.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("test 'works' is not declared" in error for error in errors))

    def test_gap_without_review_date_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            path = base / "spec/interfaces.json"
            data = json.loads(path.read_text(encoding="utf-8"))
            data["claims"][0]["tests"] = []
            data["claims"][0]["checks"] = []
            data["claims"][0]["gap"] = {"reason": "missing", "owner": "maintainer", "review": "soon"}
            path.write_text(json.dumps(data), encoding="utf-8")
            self.write_page(base)
            code, errors, _ = coverage.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("gap needs reason, owner and YYYY-MM-DD" in error for error in errors))

    def test_missing_owner_symbol_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "src/example.js").write_text("export function other() {}\n", encoding="utf-8")
            self.write_page(base)
            code, errors, _ = coverage.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("symbol 'run' is not in" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
