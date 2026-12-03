from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import check_doc_claims  # noqa: E402


class DocClaimsTests(unittest.TestCase):
    def tree(self) -> tempfile.TemporaryDirectory:
        root = tempfile.TemporaryDirectory()
        base = Path(root.name)
        (base / "docs/src").mkdir(parents=True)
        (base / "crates/one").mkdir(parents=True)
        (base / "crates/one/Cargo.toml").write_text("", encoding="utf-8")
        (base / "gates").mkdir()
        (base / "gates/a.py").write_text("", encoding="utf-8")
        (base / "agents/deepseek/plugin").mkdir(parents=True)
        (base / "agents/deepseek/plugin/index.js").write_text(
            "name: 'rhobuilder_a'\nname: 'rhobuilder_b'\n", encoding="utf-8"
        )
        (base / "mcp").mkdir()
        (base / "mcp/server.mjs").write_text("name: 'rhobuilder_x'\n", encoding="utf-8")
        (base / "fixtures/designs").mkdir(parents=True)
        (base / "fixtures/designs/a.json").write_text("{}", encoding="utf-8")
        (base / "docs/src/evidence").mkdir()
        (base / "docs/src/evidence/p5-devnet.json").write_text(
            json.dumps({"suites": {"results": [{}, {}]}}), encoding="utf-8"
        )
        (base / "docs/src/index.md").write_text(
            "- one crate, `1` gate file, `2` plugin tools, `1` MCP tool, `1` fixture, `2` suites.\n"
            "See `crates/one/Cargo.toml`.\n",
            encoding="utf-8",
        )
        (base / "docs/claims.toml").write_text(
            "[[claim]]\n"
            'page = "docs/src/index.md"\n'
            "template = '- one crate, `{gates.files}` gate file, `{plugin.tools}` plugin tools, "
            "`{mcp.tools}` MCP tool, `{fixtures.designs}` fixture, `{evidence.p5_devnet.suites}` suites.'\n",
            encoding="utf-8",
        )
        return root

    def test_a_matching_claim_passes(self) -> None:
        with self.tree() as root:
            code, errors = check_doc_claims.check(Path(root))
        self.assertEqual(code, 0, errors)

    def test_a_contradicted_claim_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "docs/src/index.md").write_text(
                "- one crate, `9` gate file, `2` plugin tools, `1` MCP tool, `1` fixture, `2` suites.\n",
                encoding="utf-8",
            )
            code, errors = check_doc_claims.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("claim is not present" in error for error in errors))

    def test_a_declaration_with_a_value_is_refused(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "docs/claims.toml").write_text(
                '[[claim]]\npage = "docs/src/index.md"\ntemplate = "- {5} crates"\n',
                encoding="utf-8",
            )
            code, errors = check_doc_claims.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("must not carry a value" in error for error in errors))

    def test_a_zero_probe_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "fixtures/designs/a.json").unlink()
            code, errors = check_doc_claims.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("measured 0" in error for error in errors))

    def test_a_missing_inline_path_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "docs/src/index.md").write_text(
                (base / "docs/src/index.md").read_text(encoding="utf-8")
                + "\nSee `crates/nope/Cargo.toml`.\n",
                encoding="utf-8",
            )
            code, errors = check_doc_claims.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("does not exist" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
