from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import check_agent_rules  # noqa: E402

INTENT = TOOLS.parent / "access" / "intent.json"


class AgentRulesTests(unittest.TestCase):
    def tree(self) -> tempfile.TemporaryDirectory:
        root = tempfile.TemporaryDirectory()
        base = Path(root.name)
        rules = json.loads(INTENT.read_text(encoding="utf-8"))["agent_rules"]
        (base / "access").mkdir(parents=True)
        (base / "access/intent.json").write_text(
            json.dumps({"agent_rules": rules}), encoding="utf-8"
        )
        (base / "templates/dapp/common/harness").mkdir(parents=True)
        (base / "templates/dapp/common/AGENTS.md").write_text(
            "The connection is read-only.\n"
            "MetaMask and Brave cannot sign a rholo deploy.\n"
            "Signed writes remain CLI-only.\n",
            encoding="utf-8",
        )
        (base / "templates/dapp/common/harness/run_suites.py").write_text(
            "import sys\n"
            "print('unit-all: not_run (set RHOBUILDER_DEVNET=1 to opt in)')\n"
            "sys.exit(2)\n",
            encoding="utf-8",
        )
        (base / "agents/deepseek/plugin").mkdir(parents=True)
        (base / "agents/deepseek/plugin/index.js").write_text(
            "name: 'rhobuilder_check'\n", encoding="utf-8"
        )
        (base / "mcp").mkdir()
        (base / "mcp/server.mjs").write_text("name: 'rhobuilder_check'\n", encoding="utf-8")
        (base / "templates/dapp/full/web/src/lib").mkdir(parents=True)
        (base / "templates/dapp/full/web/src/lib/x.ts").write_text(
            "export function readBalance() {}\n", encoding="utf-8"
        )
        return root

    def test_a_matching_tree_passes(self) -> None:
        with self.tree() as root:
            code, errors = check_agent_rules.check(Path(root))
        self.assertEqual(code, 0, errors)

    # @access:R-AGENTS
    def test_the_generated_AGENTS_md_contains_the_read_only_and_no_signing_rules(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "templates/dapp/common/AGENTS.md").write_text("read-only\n", encoding="utf-8")
            code, errors = check_agent_rules.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("cannot sign a rholo deploy" in error for error in errors))

    # @access:R-PLUGIN
    def test_the_plugin_tool_snapshot_has_no_wallet_fund_or_execute_tools(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "agents/deepseek/plugin/index.js").write_text(
                "name: 'rhobuilder_check'\nname: 'rhobuilder_wallet_sign'\n",
                encoding="utf-8",
            )
            code, errors = check_agent_rules.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("rhobuilder_wallet_sign" in error for error in errors))

    # @access:R-MCP
    def test_the_MCP_tool_snapshot_has_no_signing_or_execution_tools(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "mcp/server.mjs").write_text(
                "name: 'rhobuilder_check'\nname: 'rhobuilder_execute_deploy'\n",
                encoding="utf-8",
            )
            code, errors = check_agent_rules.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("rhobuilder_execute_deploy" in error for error in errors))

    # @access:R-TEMPLATE
    def test_template_sources_contain_no_signing_rpc_outside_the_allowlist(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "templates/dapp/full/web/src/lib/x.ts").write_text(
                "export function sign() { return window.ethereum.request({ method: 'personal_sign' }) }\n",
                encoding="utf-8",
            )
            code, errors = check_agent_rules.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("personal_sign" in error for error in errors))

    # @access:R-NOTRUN
    def test_run_suites_exits_2_without_RHOBUILDER_DEVNET_and_never_0(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "templates/dapp/common/harness/run_suites.py").write_text(
                "print('all suites passed')\n", encoding="utf-8"
            )
            code, errors = check_agent_rules.check(base)
        self.assertEqual(code, 1)
        self.assertTrue(any("expected exit 2" in error for error in errors))
