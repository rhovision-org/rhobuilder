from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import check_access_intent  # noqa: E402


def fixture_intent() -> dict:
    def bound(identifier: str, name: str, **extra: object) -> dict:
        return {
            "id": identifier,
            "claim": f"claim {identifier}",
            "fails_if": f"fails {identifier}",
            "test": {"file": "agents/deepseek/ui/test/x.test.mjs", "name": name},
            "acceptance": "AC1",
            **extra,
        }

    return {
        "schema": "rhobuilder.access-intent/v1",
        "title": "fixture",
        "summary": "fixture",
        "full_access": {
            "all_of": ["cap.provider:routable"],
            "deploy_requires": [],
            "never": [],
            "independence": "independent",
        },
        "capabilities": [
            {
                "id": "cap.provider",
                "kind": "secret",
                "owner": "studio",
                "states": ["absent", "routable"],
                "provides": ["chat"],
            }
        ],
        "networks": [
            {
                "id": "devnet",
                "read": "allowed",
                "faucet": "local-validator",
                "deploy": "allowed",
                "pre_http_refusal": False,
                "requires": [],
                "tests": ["N-1"],
            }
        ],
        "surfaces": {
            "studio_host_routes": ["/wallet"],
            "client_wallet_endpoints": ["/wallet"],
            "client_wallet_actions": ["loadWallet"],
            "plugin_tools": ["rhobuilder_check"],
            "mcp_tools": ["rhobuilder_check"],
            "template_exports": ["readBalance"],
            "template_signing_allowlist": ["eth_requestAccounts"],
            "cli_commands": ["wallet status"],
        },
        "actions": [
            {"id": "A-HOST", "surface": "studio.host", "items": ["/wallet"], "requires": [], "acceptance": "AC1"},
            {"id": "A-CLIENT", "surface": "studio.client", "items": ["/wallet"], "requires": [], "acceptance": "AC1"},
            {"id": "A-PLUGIN", "surface": "plugin", "items": ["rhobuilder_check"], "requires": [], "acceptance": "AC1"},
            {"id": "A-MCP", "surface": "mcp", "items": ["rhobuilder_check"], "requires": [], "acceptance": "AC1"},
            {"id": "A-TPL", "surface": "template", "items": ["readBalance"], "requires": [], "acceptance": "AC1"},
            {"id": "A-CLI", "surface": "cli", "items": ["wallet status"], "requires": [], "acceptance": "AC1"},
        ],
        "transitions": [bound("T-1", "one", surface="studio.client", **{"from": "a", "to": "b"})],
        "invariants": [bound("I-1", "two")],
        "network_claims": [bound("N-1", "three", network="devnet")],
        "agent_rules": [bound("R-1", "four", surface="tools")],
    }


TEST_FILE = """\
// @access:T-1
test('one', () => {});
// @access:I-1
test('two', () => {});
// @access:N-1
test('three', () => {});
// @access:R-1
test('four', () => {});
"""


class AccessIntentTests(unittest.TestCase):
    def tree(self) -> tempfile.TemporaryDirectory:
        root = tempfile.TemporaryDirectory()
        base = Path(root.name)
        (base / "access").mkdir(parents=True)
        (base / "docs/src").mkdir(parents=True)
        (base / "agents/deepseek/ui/test").mkdir(parents=True)
        (base / "agents/deepseek/plugin").mkdir(parents=True)
        (base / "mcp").mkdir()
        (base / "deploy/public-hosting/src").mkdir(parents=True)
        (base / "deploy/public-hosting/src/server.mjs").write_text(
            "export {};\n", encoding="utf-8"
        )
        (base / "templates/dapp/full/web/src/lib").mkdir(parents=True)
        (base / "crates/rhobuilder-cli/src").mkdir(parents=True)

        intent = fixture_intent()
        (base / "access/intent.json").write_text(json.dumps(intent, indent=2), encoding="utf-8")
        (base / "docs/src/studio-spec.md").write_text("| AC1 | fixture | proof |\n", encoding="utf-8")
        (base / "docs/src/access-model.md").write_text(
            check_access_intent.render(intent), encoding="utf-8"
        )
        (base / "agents/deepseek/ui/index.js").write_text(
            "if (path === '/wallet') {}\n", encoding="utf-8"
        )
        (base / "agents/deepseek/ui/client.js").write_text(
            "function loadWallet(network) { return walletPost('/wallet', {}); }\n", encoding="utf-8"
        )
        (base / "agents/deepseek/plugin/index.js").write_text(
            "name: 'rhobuilder_check'\n", encoding="utf-8"
        )
        (base / "mcp/server.mjs").write_text("name: 'rhobuilder_check'\n", encoding="utf-8")
        (base / "templates/dapp/full/web/src/lib/rholo.ts").write_text(
            "export function readBalance() {}\n", encoding="utf-8"
        )
        (base / "crates/rhobuilder-cli/src/main.rs").write_text(
            "enum Command {\n"
            "    Wallet {\n"
            "        #[command(subcommand)]\n"
            "        command: WalletCommand,\n"
            "    },\n"
            "}\n"
            "enum WalletCommand {\n"
            "    Status,\n"
            "}\n",
            encoding="utf-8",
        )
        (base / "agents/deepseek/ui/test/x.test.mjs").write_text(TEST_FILE, encoding="utf-8")
        return root

    def test_a_matching_intent_passes(self) -> None:
        with self.tree() as root:
            code, errors, count = check_access_intent.check(Path(root))
        self.assertEqual(code, 0, errors)
        self.assertEqual(count["tests"], 4)

    def test_an_undeclared_host_route_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "agents/deepseek/ui/index.js").write_text(
                "if (path === '/wallet') {}\nif (path === '/wallet/evil') {}\n", encoding="utf-8"
            )
            code, errors, _ = check_access_intent.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("/wallet/evil" in error and "undeclared" in error for error in errors))

    def test_an_undeclared_client_endpoint_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "agents/deepseek/ui/client.js").write_text(
                "function loadWallet() { return walletPost('/wallet', {}); }\n"
                "function evil() { return walletPost('/wallet/evil', {}); }\n",
                encoding="utf-8",
            )
            code, errors, _ = check_access_intent.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("/wallet/evil" in error and "undeclared" in error for error in errors))

    def test_an_undeclared_non_wallet_route_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "agents/deepseek/ui/index.js").write_text(
                "if (path === '/wallet') {}\nif (path === '/studio/catalog') {}\n",
                encoding="utf-8",
            )
            code, errors, _ = check_access_intent.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("/studio/catalog" in error and "undeclared" in error for error in errors))

    def test_an_undeclared_cli_command_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            main = base / "crates/rhobuilder-cli/src/main.rs"
            main.write_text(
                main.read_text(encoding="utf-8").replace(
                    "enum WalletCommand {\n    Status,\n}",
                    "enum WalletCommand {\n    Status,\n    Evil,\n}",
                ),
                encoding="utf-8",
            )
            code, errors, _ = check_access_intent.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("wallet evil" in error for error in errors))

    def test_unknown_cli_syntax_fails_closed(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "crates/rhobuilder-cli/src/main.rs").write_text(
                "this is not a clap command\n", encoding="utf-8"
            )
            code, errors, _ = check_access_intent.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("surface extraction failed" in error for error in errors))

    def test_an_unbound_claim_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "agents/deepseek/ui/test/x.test.mjs").write_text(
                TEST_FILE.replace("// @access:I-1\n", ""), encoding="utf-8"
            )
            code, errors, _ = check_access_intent.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("I-1" in error and "no test carries" in error for error in errors))

    def test_a_dangling_tag_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            path = base / "agents/deepseek/ui/test/x.test.mjs"
            path.write_text(
                path.read_text(encoding="utf-8")
                + "// @access:I-NOPE\ntest('dangling', () => {});\n",
                encoding="utf-8",
            )
            code, errors, _ = check_access_intent.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("I-NOPE" in error and "no intent claim" in error for error in errors))

    def test_a_renamed_test_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "agents/deepseek/ui/test/x.test.mjs").write_text(
                TEST_FILE.replace("test('one'", "test('renamed'"), encoding="utf-8"
            )
            code, errors, _ = check_access_intent.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("T-1" in error and "intent names" in error for error in errors))

    def test_a_stale_page_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            page = base / "docs/src/access-model.md"
            page.write_text(page.read_text(encoding="utf-8") + "hand edit\n", encoding="utf-8")
            code, errors, _ = check_access_intent.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("stale" in error for error in errors))

    def test_a_duplicate_id_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            intent = json.loads((base / "access/intent.json").read_text(encoding="utf-8"))
            intent["invariants"].append(dict(intent["invariants"][0]))
            (base / "access/intent.json").write_text(json.dumps(intent), encoding="utf-8")
            (base / "docs/src/access-model.md").write_text(
                check_access_intent.render(intent), encoding="utf-8"
            )
            code, errors, _ = check_access_intent.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("duplicate id" in error for error in errors))

    def test_zero_bound_tests_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "agents/deepseek/ui/test/x.test.mjs").write_text("", encoding="utf-8")
            code, errors, _ = check_access_intent.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("no @access tags" in error for error in errors))

    def test_an_unknown_acceptance_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            intent = json.loads((base / "access/intent.json").read_text(encoding="utf-8"))
            intent["transitions"][0]["acceptance"] = "AC999"
            (base / "access/intent.json").write_text(json.dumps(intent), encoding="utf-8")
            (base / "docs/src/access-model.md").write_text(
                check_access_intent.render(intent), encoding="utf-8"
            )
            code, errors, _ = check_access_intent.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("AC999" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
