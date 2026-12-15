from __future__ import annotations

import contextlib
import io
import json
import os
import socket
import stat
import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path
from types import SimpleNamespace

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import launch_dsh  # noqa: E402


def fake_script(directory: Path, name: str, body: str) -> Path:
    path = directory / name
    path.write_text(f"#!/bin/sh\n{body}\n", encoding="utf-8")
    path.chmod(path.stat().st_mode | stat.S_IEXEC)
    return path


def args_for(**overrides):
    values = {
        "base_url": None,
        "api": "openai-completions",
        "api_key_env": None,
        "model": "deepseek-v4-flash",
        "reasoning_effort": None,
        "study": None,
        "mode": "headless",
        "provider": None,
        "preset": None,
        "workspace": None,
        "wallet": None,
        "with_mcp": False,
        "no_mcp": True,
        "headless": False,
        "web": False,
        "no_ui": False,
        "port": None,
        "host": None,
        "public_url": None,
        "trusted_host": None,
        "tls_cert": None,
        "tls_key": None,
        "hosted": False,
        "environment": None,
        "no_open": False,
        "permission_mode": "workspace-write",
        "dsh_home": "/tmp/rhobuilder-dsh-home",
        "task": [],
        "timeout": 10,
        "dsh": None,
        "rhobuilder": None,
        "node": None,
        "no_npx": True,
        "skills": "core",
        "work_mode": None,
        "no_docs_build": False,
        "root": launch_dsh.ROOT,
    }
    values.update(overrides)
    return SimpleNamespace(**values)


class OverlayTests(unittest.TestCase):
    def setUp(self) -> None:
        self.config = launch_dsh.load_config()
        self.cli = launch_dsh.Command(["/usr/bin/rhobuilder"], "binary")

    def test_plugin_row_mounts_the_absolute_index(self) -> None:
        overlay = launch_dsh.build_overlay(args_for(), self.config, self.cli)
        insert = overlay[0]["insert"]
        assert insert[0]["id"] == "rhobuilder-tools"
        assert insert[0]["name"].endswith("agents/deepseek/plugin/index.js")
        assert insert[0]["config"]["command"] == "/usr/bin/rhobuilder"
        assert insert[0]["config"]["registry"].endswith("/registry")

    def test_default_overlay_names_the_model(self) -> None:
        overlay = launch_dsh.build_overlay(args_for(), self.config, self.cli)
        ids = [row.get("id") for row in overlay]
        self.assertIn("llm-deepseek", ids)
        self.assertIn("agent-default-model", ids)
        default = next(row for row in overlay if row.get("id") == "agent-default-model")
        assert default["config"]["model"] == "deepseek-v4-flash"

    def test_web_mounts_the_branded_ui_and_default_persona(self) -> None:
        overlay = launch_dsh.build_overlay(args_for(mode="web"), self.config, self.cli)
        inserts = [row["insert"] for row in overlay if "insert" in row]
        items = [item for batch in inserts for item in batch]
        ui = next(item for item in items if item.get("id") == "rhobuilder-ui")
        self.assertTrue(ui["name"].endswith("agents/deepseek/ui/index.js"))
        brand = next(row for row in overlay if row.get("id") == "ui-brand-official")
        self.assertTrue(brand["disabled"])
        preset = next(item for item in items if item.get("id") == "preset-rhobuilder")
        self.assertEqual(preset["config"]["id"], "rhobuilder")
        registry = next(row for row in overlay if row.get("id") == "agent-preset-registry")
        self.assertEqual(registry["config"]["default"], "rhobuilder-planner")
        ids = [item.get("id") for item in items]
        self.assertIn("preset-rhobuilder-reviewer", ids)
        self.assertIn("preset-rhobuilder-prover", ids)
        self.assertIn("preset-rhobuilder-planner", ids)
        self.assertIn("preset-rhobuilder-lead-contracts", ids)
        self.assertIn("preset-rhobuilder-specialist-rholang", ids)

    def test_web_overlay_leaves_provider_rows_to_settings(self) -> None:
        overlay = launch_dsh.build_overlay(args_for(mode="web"), self.config, self.cli)
        ids = [row.get("id") for row in overlay]
        self.assertNotIn("llm-deepseek", ids)
        self.assertNotIn("llm-pi-ai", ids)
        account = next(row for row in overlay if row.get("id") == "llm-deepseek-account")
        self.assertTrue(account["disabled"])
        default = next(row for row in overlay if row.get("id") == "agent-default-model")
        self.assertEqual(default["config"], {"provider": "", "model": ""})
        models = next(row for row in overlay if row.get("id") == "ui-settings-models")
        self.assertFalse(models["config"]["credentialOnboarding"])

    def test_headless_provider_uses_the_declared_route(self) -> None:
        overlay = launch_dsh.build_overlay(
            args_for(mode="headless", provider="openai", model="gpt-5.5"),
            self.config,
            self.cli,
        )
        route = next(row for row in overlay if row.get("id") == "llm-pi-ai")
        self.assertEqual(route["config"]["providers"]["openai"]["baseURL"], "https://api.openai.com/v1")
        self.assertEqual(route["config"]["providers"]["openai"]["models"], [{"id": "gpt-5.5"}])
        self.assertTrue(next(row for row in overlay if row.get("id") == "llm-deepseek")["disabled"])
        default = next(row for row in overlay if row.get("id") == "agent-default-model")
        self.assertEqual(default["config"], {"provider": "openai", "model": "gpt-5.5"})

    def test_solo_family_defaults_to_the_base_persona(self) -> None:
        overlay = launch_dsh.build_overlay(
            args_for(mode="web", preset="solo"), self.config, self.cli
        )
        registry = next(row for row in overlay if row.get("id") == "agent-preset-registry")
        self.assertEqual(registry["config"]["default"], "rhobuilder")

    def test_pair_family_defaults_to_the_architect(self) -> None:
        overlay = launch_dsh.build_overlay(
            args_for(mode="web", preset="pair"), self.config, self.cli
        )
        registry = next(row for row in overlay if row.get("id") == "agent-preset-registry")
        self.assertEqual(registry["config"]["default"], "rhobuilder-architect")

    def test_no_ui_omits_the_ui_and_brand_override(self) -> None:
        overlay = launch_dsh.build_overlay(
            args_for(mode="web", no_ui=True), self.config, self.cli
        )
        ids = [row.get("id") for row in overlay]
        self.assertNotIn("ui-brand-official", ids)
        inserts = [row["insert"] for row in overlay if "insert" in row]
        self.assertFalse(any(item.get("id") == "rhobuilder-ui" for batch in inserts for item in batch))

    def test_web_launch_argv_passes_port_and_no_open(self) -> None:
        args = args_for(mode="web", port=3082, no_open=True)
        dsh = launch_dsh.Command(["dsh"], "binary")
        argv = launch_dsh._launch_argv(args, dsh, Path("/tmp/patch.yml"), None)
        self.assertEqual(argv[-3:], ["--port", "3082", "--no-open"])

    def test_devnet_probe_uses_the_shared_status_and_keeps_a_hint(self) -> None:
        healthy = {
            "node": {"reachable": True, "healthy": True, "latestBlockNumber": 9},
            "container": {"exists": True},
            "nextCommand": "python3 tools/devnet.py onboard --json",
        }
        with mock.patch.object(launch_dsh.devnet, "status", return_value=healthy):
            check = launch_dsh._probe_devnet(args_for())
        self.assertEqual(check.status, "ok")
        self.assertIn("block 9", check.detail)

        down = {
            "node": {"reachable": False, "healthy": False, "error": "down"},
            "container": {"exists": True},
            "nextCommand": "python3 tools/devnet.py --container devnet-bootstrap start",
        }
        with mock.patch.object(launch_dsh.devnet, "status", return_value=down):
            check = launch_dsh._probe_devnet(args_for())
        self.assertEqual(check.status, "not_run")
        self.assertIn("devnet.py --container devnet-bootstrap start", check.hint or "")

    def test_api_key_is_setup_required_when_unset(self) -> None:
        with mock.patch.dict(os.environ, {"DEEPSEEK_API_KEY": ""}):
            check = launch_dsh._probe_key(args_for())
        self.assertEqual(check.status, "setup")
        self.assertIn("DEEPSEEK_API_KEY", check.detail)

    def test_headless_inserts_the_registry_and_hierarchy(self) -> None:
        overlay = launch_dsh.build_overlay(
            args_for(mode="headless"), self.config, self.cli
        )
        inserts = [row["insert"] for row in overlay if "insert" in row]
        ids = [item.get("id") for batch in inserts for item in batch]
        self.assertIn("agent-preset-registry", ids)
        self.assertIn("preset-rhobuilder-planner", ids)
        self.assertIn("preset-rhobuilder-lead-contracts", ids)
        self.assertIn("preset-rhobuilder-specialist-rholang", ids)

    def test_hierarchy_delegation_depth_is_bounded(self) -> None:
        overlay = launch_dsh.build_overlay(
            args_for(mode="web"), self.config, self.cli
        )
        items = [item for row in overlay if "insert" in row for item in row["insert"]]
        by_id = {item["config"]["id"]: item for item in items if item.get("name") == "@deepseek-ai/dsh-agent-preset"}
        planner = by_id["rhobuilder-planner"]
        planner_sub = next(p for p in planner["config"]["plugins"] if p.get("id") == "tool-subagent")
        self.assertEqual(planner_sub["config"]["maxDepth"], 2)
        lead = by_id["rhobuilder-lead-contracts"]
        lead_sub = next(p for p in lead["config"]["plugins"] if p.get("id") == "tool-subagent")
        self.assertEqual(lead_sub["config"]["maxDepth"], 1)
        specialist = by_id["rhobuilder-specialist-rholang"]
        self.assertFalse(any(p.get("id") == "tool-subagent" for p in specialist["config"]["plugins"]))

    def test_web_always_mounts_the_family_roster(self) -> None:
        overlay = launch_dsh.build_overlay(
            args_for(mode="web", preset="solo"), self.config, self.cli
        )
        inserts = [row["insert"] for row in overlay if "insert" in row]
        ids = [item.get("id") for batch in inserts for item in batch]
        self.assertIn("preset-rhobuilder-architect", ids)
        self.assertIn("preset-rhobuilder-reviewer", ids)
        self.assertIn("preset-rhobuilder-prover", ids)

    def test_yaml_renders_a_mapping_and_list(self) -> None:
        text = launch_dsh.render_yaml(
            [{"insert": [{"id": "x", "name": "/tmp/x.js", "config": {"a": [1, 2]}}]}]
        )
        self.assertIn("- insert:", text)
        self.assertIn("    - id: x", text)
        self.assertIn("        a:", text)
        self.assertIn("          - 1", text)

    def test_core_pack_includes_the_procedure(self) -> None:
        names = launch_dsh._skill_selection(args_for(skills="core"), self.config)
        self.assertIn("rhobuilder-build", names)
        self.assertIn("rhobuilder-rholang", names)
        self.assertIn("rhobuilder-agent-coordination", names)
        self.assertIsNone(launch_dsh._skill_selection(args_for(skills="full"), self.config))
        self.assertEqual(launch_dsh._skill_selection(args_for(skills="none"), self.config), [])
        formal = launch_dsh._skill_selection(args_for(skills="formal"), self.config)
        self.assertIn("rhobuilder-lean4", formal)

    def test_provider_table_is_shipped_with_endpoints(self) -> None:
        providers = self.config["providers"]
        self.assertEqual(
            set(providers),
            {"deepseek", "openai", "anthropic", "kimi", "minimax", "custom"},
        )
        self.assertEqual(providers["deepseek"]["route"], "llm-deepseek")
        self.assertEqual(providers["openai"]["base_url"], "https://api.openai.com/v1")
        self.assertTrue(providers["anthropic"]["base_url"].startswith("https://"))

    def test_ui_row_passes_the_studio_catalog(self) -> None:
        row = launch_dsh._ui_row(args_for(mode="web"), self.cli, self.config)
        config = row["config"]
        self.assertIn("providers", config)
        self.assertIn("skills", config)
        self.assertEqual(config["defaults"]["family"], "team")
        self.assertEqual(config["defaults"]["skillProfile"], "core")
        self.assertIn("core", config["skillProfiles"])
        self.assertIn("formal", config["skillProfiles"])
        self.assertTrue(any(item["slug"] == "deepseek" for item in config["providers"]))

    def test_ui_row_exposes_hosted_lifecycle_facts(self) -> None:
        with mock.patch.dict(
            os.environ,
            {
                "RHOBUILDER_ACCOUNT_URL": "https://build.rholo.org/",
                "RHOBUILDER_IDLE_MINUTES": "30",
            },
            clear=False,
        ):
            row = launch_dsh._ui_row(
                args_for(
                    mode="web",
                    hosted=True,
                    public_url="https://abc.build.rholo.org/",
                ),
                self.cli,
                self.config,
            )
        config = row["config"]
        self.assertTrue(config["hosted"])
        self.assertEqual(config["publicUrl"], "https://abc.build.rholo.org/")
        self.assertEqual(config["accountUrl"], "https://build.rholo.org/")
        self.assertEqual(config["idleMinutes"], 30)

    def test_ui_row_omits_hosted_lifecycle_for_a_local_launch(self) -> None:
        with mock.patch.dict(
            os.environ,
            {
                "RHOBUILDER_ACCOUNT_URL": "https://build.rholo.org/",
                "RHOBUILDER_IDLE_MINUTES": "30",
            },
            clear=False,
        ):
            row = launch_dsh._ui_row(
                args_for(mode="web", public_url="https://abc.build.rholo.org/"),
                self.cli,
                self.config,
            )
        config = row["config"]
        self.assertFalse(config["hosted"])
        self.assertNotIn("publicUrl", config)
        self.assertNotIn("accountUrl", config)
        self.assertNotIn("idleMinutes", config)

    def test_ui_row_exposes_the_public_environment(self) -> None:
        with mock.patch.dict(
            os.environ,
            {"RHOBUILDER_PUBLIC_USER": "alice@example.com"},
            clear=False,
        ):
            row = launch_dsh._ui_row(
                args_for(
                    mode="web",
                    hosted=True,
                    environment="public",
                    public_url="https://studio.example.com/",
                ),
                self.cli,
                self.config,
            )
        config = row["config"]
        self.assertEqual(config["environment"], "public")
        self.assertEqual(config["signIn"], "oauth")
        self.assertEqual(config["publicAccount"], "alice@example.com")
        self.assertEqual(config["publicUrl"], "https://studio.example.com/")

    def test_ui_row_marks_local_and_private_environments(self) -> None:
        local = launch_dsh._ui_row(args_for(mode="web"), self.cli, self.config)["config"]
        self.assertEqual(local["environment"], "local")
        self.assertEqual(local["signIn"], "launch-link")
        self.assertNotIn("publicAccount", local)
        private = launch_dsh._ui_row(
            args_for(
                mode="web",
                hosted=True,
                environment="private-hosted",
                public_url="https://alice.studio.example.com/",
            ),
            self.cli,
            self.config,
        )["config"]
        self.assertEqual(private["environment"], "private-hosted")
        self.assertEqual(private["signIn"], "launch-link")

    def test_public_environment_requires_hosted_and_the_control_plane(self) -> None:
        err = io.StringIO()
        with mock.patch.object(launch_dsh, "load_config", return_value=self.config), contextlib.redirect_stderr(err):
            code = launch_dsh.main(["--environment", "public", "--check"])
        self.assertEqual(code, 2)
        self.assertIn("requires --hosted", err.getvalue())
        with mock.patch.dict(os.environ, {}, clear=True), mock.patch.object(
            launch_dsh, "load_config", return_value=self.config
        ), contextlib.redirect_stderr(err):
            code = launch_dsh.main(
                [
                    "--hosted",
                    "--environment",
                    "public",
                    "--dsh-home",
                    "/tmp/public-home",
                    "--workspace",
                    "/tmp/public-workspace",
                    "--check",
                ]
            )
        self.assertEqual(code, 2)
        self.assertIn("rhobuilder-public control plane", err.getvalue())

    def test_child_env_sets_the_environment(self) -> None:
        args = args_for(environment="public", hosted=True, workspace="/tmp/ws")
        env = launch_dsh.child_env(args, "web")
        self.assertEqual(env["RHOBUILDER_ENVIRONMENT"], "public")
        self.assertNotIn("DEEPSEEK_API_KEY", env)

    def test_ui_row_drops_invalid_hosted_lifecycle_values(self) -> None:
        with mock.patch.dict(
            os.environ,
            {
                "RHOBUILDER_ACCOUNT_URL": "javascript:alert(1)",
                "RHOBUILDER_IDLE_MINUTES": "not-a-number",
            },
            clear=False,
        ):
            row = launch_dsh._ui_row(
                args_for(mode="web", hosted=True, public_url="not a url"),
                self.cli,
                self.config,
            )
        config = row["config"]
        self.assertTrue(config["hosted"])
        self.assertNotIn("publicUrl", config)
        self.assertNotIn("accountUrl", config)
        self.assertNotIn("idleMinutes", config)


class ProviderTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.home = Path(self.temp.name)
        self.config = launch_dsh.load_config()

    def tearDown(self) -> None:
        self.temp.cleanup()

    def test_stored_key_refs_reads_only_the_refs_map(self) -> None:
        (self.home / ".credentials.yaml").write_text(
            "version: 1\nrefs:\n  OPENAI_API_KEY:\n    kind: api-key\n"
            "  DEEPSEEK_API_KEY:\n    kind: api-key\nother:\n  value: hidden\n",
            encoding="utf-8",
        )
        refs = launch_dsh.stored_key_refs(self.home)
        self.assertEqual(refs, {"OPENAI_API_KEY", "DEEPSEEK_API_KEY"})

    def test_available_providers_honors_environment_and_store(self) -> None:
        (self.home / ".credentials.yaml").write_text(
            "refs:\n  OPENAI_API_KEY:\n    kind: api-key\n", encoding="utf-8"
        )
        with mock.patch.dict(os.environ, {"ANTHROPIC_API_KEY": "test"}, clear=False):
            available = launch_dsh.available_providers(self.config, self.home)
        self.assertIn("openai", available)
        self.assertIn("anthropic", available)
        self.assertNotIn("deepseek", available)

    def test_probe_key_is_warn_for_web_and_setup_for_headless(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True):
            web = launch_dsh._probe_key(args_for(mode="web", provider="deepseek"), self.config, self.home)
            headless = launch_dsh._probe_key(
                args_for(mode="headless", provider="deepseek"), self.config, self.home
            )
        self.assertEqual(web.status, "warn")
        self.assertEqual(headless.status, "setup")

    def test_headless_probe_refuses_implicit_file_keys(self) -> None:
        (self.home / ".credentials.yaml").write_text(
            "refs:\n  DEEPSEEK_API_KEY:\n    kind: api-key\n", encoding="utf-8"
        )
        with mock.patch.dict(os.environ, {}, clear=True):
            check = launch_dsh._probe_key(
                args_for(mode="headless", provider="deepseek"), self.config, self.home
            )
        self.assertEqual(check.status, "setup")
        self.assertIn("--provider-key-source", check.hint or "")

    def test_dotenv_names_are_not_implicit_key_sources(self) -> None:
        (self.home / ".env").write_text("export DEEPSEEK_API_KEY=sk-test-value\n", encoding="utf-8")
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertIn("deepseek", launch_dsh.available_providers(self.config, self.home))
            implicit = launch_dsh._probe_key(
                args_for(mode="headless", provider="deepseek"), self.config, self.home
            )
        self.assertEqual(implicit.status, "setup")
        self.assertNotIn("sk-test-value", implicit.detail)
        with mock.patch.dict(os.environ, {"DEEPSEEK_API_KEY": "sk-test-value"}, clear=True):
            explicit = launch_dsh._probe_key(
                args_for(
                    mode="headless",
                    provider="deepseek",
                    provider_key_source="env:DEEPSEEK_API_KEY",
                ),
                self.config,
                self.home,
            )
        self.assertEqual(explicit.status, "ok")
        self.assertNotIn("sk-test-value", explicit.detail)

    def test_billing_urls_reject_credentials_and_query_strings(self) -> None:
        self.assertEqual(
            launch_dsh._http_url("https://platform.example.com/usage"),
            "https://platform.example.com/usage",
        )
        self.assertEqual(launch_dsh._http_url("https://example.com/usage?token=x"), "")
        self.assertEqual(launch_dsh._http_url("https://user:pass@example.com"), "")
        self.assertEqual(launch_dsh._http_url("javascript:alert(1)"), "")

    def test_provider_rows_carry_billing_declarations(self) -> None:
        rows = launch_dsh._provider_rows(self.config)
        deepseek = next(row for row in rows if row["slug"] == "deepseek")
        self.assertTrue(deepseek["billingURL"].startswith("https://"))
        self.assertTrue(deepseek["docsURL"].startswith("https://"))
        custom = next(row for row in rows if row["slug"] == "custom")
        self.assertEqual(custom["billingURL"], "")

    def test_provider_rows_carry_api_and_model_declarations(self) -> None:
        rows = launch_dsh._provider_rows(self.config)
        openai = next(row for row in rows if row["slug"] == "openai")
        self.assertEqual(openai["api"], "openai-completions")
        self.assertIn("gpt-5.5", openai["models"])
        deepseek = next(row for row in rows if row["slug"] == "deepseek")
        self.assertIn("deepseek-flash", deepseek["models"])


class WalletTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.workspace = self.root / "workspace"
        self.workspace.mkdir()

    def tearDown(self) -> None:
        self.temp.cleanup()

    def _wallet(self, address: str = "1111wallet") -> Path:
        path = self.workspace / ".ops" / "wallet" / "wallet.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(
            json.dumps({"schema": "rhobuilder.wallet/v1", "address": address}),
            encoding="utf-8",
        )
        return path

    def test_wallet_path_defaults_to_the_workspace(self) -> None:
        args = args_for(workspace=str(self.workspace))
        self.assertEqual(
            launch_dsh.wallet_path(args),
            (self.workspace / ".ops" / "wallet" / "wallet.json").resolve(),
        )

    def test_wallet_path_honors_the_flag_and_environment(self) -> None:
        explicit = self.root / "explicit.json"
        args = args_for(wallet=str(explicit))
        self.assertEqual(launch_dsh.wallet_path(args), explicit.resolve())
        with mock.patch.dict(os.environ, {"RHOBUILDER_WALLET": str(explicit)}, clear=False):
            self.assertEqual(
                launch_dsh.wallet_path(args_for()), explicit.resolve()
            )

    def test_wallet_probe_reports_only_the_public_address(self) -> None:
        args = args_for(workspace=str(self.workspace))
        missing = launch_dsh._probe_wallet(args)
        self.assertEqual(missing.status, "warn")
        self._wallet("1111public")
        present = launch_dsh._probe_wallet(args)
        self.assertEqual(present.status, "ok")
        self.assertIn("configured", present.detail)
        self.assertNotIn("1111public", present.detail)
        self.assertNotIn("secret", present.detail)

    def test_ui_row_passes_public_tenant_identity(self) -> None:
        with mock.patch.dict(
            os.environ,
            {
                "RHOBUILDER_TENANT_ADDRESS": "1111tenant",
                "RHOBUILDER_TENANT_NETWORK": "testnet",
                "RHOBUILDER_EXPLORE_URL": "http://127.0.0.1:40403",
            },
            clear=False,
        ):
            row = launch_dsh._ui_row(
                args_for(mode="web", workspace=str(self.workspace)),
                launch_dsh.Command(["/usr/bin/rhobuilder"], "binary"),
                launch_dsh.load_config(),
            )
        tenant = row["config"]["tenant"]
        self.assertEqual(tenant["address"], "1111tenant")
        self.assertEqual(tenant["network"], "testnet")
        self.assertEqual(tenant["exploreUrl"], "http://127.0.0.1:40403")
        self.assertNotIn("secret", json.dumps(tenant))

    def test_ui_row_passes_public_wallet_state(self) -> None:
        self._wallet("1111public")
        row = launch_dsh._ui_row(
            args_for(mode="web", workspace=str(self.workspace)),
            launch_dsh.Command(["/usr/bin/rhobuilder"], "binary"),
            launch_dsh.load_config(),
        )
        wallet = row["config"]["wallet"]
        self.assertTrue(wallet["configured"])
        self.assertEqual(wallet["address"], "1111public")
        self.assertIn(".ops/wallet/wallet.json", wallet["path"])
        self.assertNotIn("ciphertext", json.dumps(wallet))


class NodeTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.directory = Path(self.temp.name)
        self.config = launch_dsh.load_config()

    def tearDown(self) -> None:
        self.temp.cleanup()

    def _node(self, version: str) -> Path:
        return fake_script(self.directory, f"node-{version}", f"echo v{version}")

    def test_node_below_the_dsh_engine_floor_is_setup(self) -> None:
        check = launch_dsh._probe_node(
            args_for(node=str(self._node("22.22.2"))), self.config
        )
        self.assertEqual(check.status, "setup")
        self.assertIn("24.9.0", check.detail)
        self.assertIn("Install Node 24.9.0+", check.hint or "")

    def test_node_at_or_above_the_engine_floor_is_ok(self) -> None:
        check = launch_dsh._probe_node(
            args_for(node=str(self._node("24.9.0"))), self.config
        )
        self.assertEqual(check.status, "ok")
        check = launch_dsh._probe_node(
            args_for(node=str(self._node("25.1.0"))), self.config
        )
        self.assertEqual(check.status, "ok")

    def test_missing_node_is_a_failure(self) -> None:
        check = launch_dsh._probe_node(
            args_for(node=str(self.directory / "missing-node")), self.config
        )
        self.assertEqual(check.status, "fail")


class SkillExportTests(unittest.TestCase):
    def test_export_prunes_only_rhobuilder_owned_skills(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / "skills"
            (out / "rhobuilder-old").mkdir(parents=True)
            (out / "rhobuilder-old" / "SKILL.md").write_text("old", encoding="utf-8")
            (out / "other-app").mkdir(parents=True)
            (out / "other-app" / "SKILL.md").write_text("keep", encoding="utf-8")
            files = {out / "rhobuilder-new" / "SKILL.md": "new"}
            launch_dsh._export_files_to(files, out)
            self.assertFalse((out / "rhobuilder-old").exists())
            self.assertTrue((out / "other-app" / "SKILL.md").is_file())
            self.assertTrue((out / "rhobuilder-new" / "SKILL.md").is_file())


class HomeTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(self.temp.name)
        self.user_home = self.base / "user-home"
        self.legacy = self.base / "legacy-home"
        self.explicit = self.base / "explicit-home"
        self.config = launch_dsh.load_config()
        self.patches = [
            mock.patch.object(launch_dsh, "default_dsh_home", return_value=self.user_home),
            mock.patch.object(launch_dsh, "legacy_dsh_home", return_value=self.legacy),
        ]
        for patch in self.patches:
            patch.start()

    def tearDown(self) -> None:
        for patch in reversed(self.patches):
            patch.stop()
        self.temp.cleanup()

    def _store_key(self, home: Path, ref: str = "DEEPSEEK_API_KEY") -> None:
        home.mkdir(parents=True, exist_ok=True)
        (home / ".credentials.yaml").write_text(
            f"version: 1\nrefs:\n  {ref}:\n    kind: api-key\n", encoding="utf-8"
        )

    def test_default_home_is_user_level(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True):
            home, note = launch_dsh.resolve_dsh_home(args_for(dsh_home=None), self.config)
        self.assertEqual(home, self.user_home)
        self.assertIsNone(note)

    def test_env_and_flag_override_the_default(self) -> None:
        with mock.patch.dict(os.environ, {"DSH_HOME": str(self.explicit)}, clear=True):
            home, _ = launch_dsh.resolve_dsh_home(args_for(dsh_home=None), self.config)
        self.assertEqual(home, self.explicit.resolve())
        with mock.patch.dict(os.environ, {"DSH_HOME": str(self.user_home)}, clear=True):
            home, _ = launch_dsh.resolve_dsh_home(
                args_for(dsh_home=str(self.explicit)), self.config
            )
        self.assertEqual(home, self.explicit.resolve())

    def test_legacy_home_is_used_only_when_it_holds_the_selected_key(self) -> None:
        self._store_key(self.legacy)
        with mock.patch.dict(os.environ, {}, clear=True):
            home, note = launch_dsh.resolve_dsh_home(args_for(dsh_home=None), self.config)
        self.assertEqual(home, self.legacy)
        self.assertIn("DEEPSEEK_API_KEY", note or "")
        self.assertNotIn("sk-", note or "")
        # An explicit home never falls back.
        with mock.patch.dict(os.environ, {}, clear=True):
            home, note = launch_dsh.resolve_dsh_home(
                args_for(dsh_home=str(self.user_home)), self.config
            )
        self.assertEqual(home, self.user_home.resolve())
        self.assertIsNone(note)

    def test_explicit_env_home_never_falls_back_to_legacy(self) -> None:
        self._store_key(self.legacy)
        with mock.patch.dict(os.environ, {"DSH_HOME": str(self.user_home)}, clear=True):
            home, note = launch_dsh.resolve_dsh_home(args_for(dsh_home=None), self.config)
        self.assertEqual(home, self.user_home.resolve())
        self.assertIsNone(note)

    def test_newer_user_key_beats_the_legacy_store(self) -> None:
        self._store_key(self.legacy)
        self._store_key(self.user_home)
        with mock.patch.dict(os.environ, {}, clear=True):
            home, note = launch_dsh.resolve_dsh_home(args_for(dsh_home=None), self.config)
        self.assertEqual(home, self.user_home)
        self.assertIsNone(note)

    def test_purge_provider_refs_preserves_other_refs_and_records(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            path = home / ".credentials.yaml"
            path.write_text(
                "version: 1\nrefs:\n  DEEPSEEK_API_KEY: sk-canary\n  OTHER_REF: keep\n"
                "records:\n  llm/route:\n    kind: token\n    value: record\n",
                encoding="utf-8",
            )
            removed = launch_dsh.purge_provider_refs(home, {"DEEPSEEK_API_KEY"})
            text = path.read_text(encoding="utf-8")
            mode = path.stat().st_mode & 0o077
        self.assertEqual(removed, ["DEEPSEEK_API_KEY"])
        self.assertNotIn("sk-canary", text)
        self.assertIn("OTHER_REF: keep", text)
        self.assertIn("records:", text)
        self.assertIn("value: record", text)
        self.assertEqual(mode, 0)

    def test_purge_provider_refs_removes_empty_refs_section(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            path = home / ".credentials.yaml"
            path.write_text(
                "version: 1\nrefs:\n  DEEPSEEK_API_KEY: sk-canary\nrecords: {}\n",
                encoding="utf-8",
            )
            removed = launch_dsh.purge_provider_refs(home, {"DEEPSEEK_API_KEY"})
            text = path.read_text(encoding="utf-8")
        self.assertEqual(removed, ["DEEPSEEK_API_KEY"])
        self.assertNotIn("refs:", text)
        self.assertIn("records: {}", text)

    def test_explicit_launch_key_source_uses_a_one_shot_descriptor(self) -> None:
        with mock.patch.dict(
            os.environ, {"DEEPSEEK_API_KEY": "launch-canary"}, clear=False
        ):
            args = args_for(
                mode="headless",
                provider="deepseek",
                provider_key_source="env:DEEPSEEK_API_KEY",
            )
            ref, channel, error = launch_dsh.prepare_provider_key_source(args, self.config)
            assert error is None and channel is not None
            self.assertEqual(ref, "DEEPSEEK_API_KEY")
            self.assertNotIn("DEEPSEEK_API_KEY", os.environ)
            client = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            client.connect(channel["path"])
            chunks = []
            while True:
                chunk = client.recv(4096)
                if not chunk:
                    break
                chunks.append(chunk)
            client.close()
            value = b"".join(chunks).decode("utf-8").strip()
            channel["thread"].join(timeout=2)
            launch_dsh.close_credential_channel(channel)
        self.assertEqual(value, "launch-canary")
        _ref, channel, error = launch_dsh.prepare_provider_key_source(
            args_for(mode="headless", provider="deepseek"), self.config
        )
        self.assertIsNone(channel)
        self.assertIn("--provider-key-source", error or "")

    def test_hosted_persistent_source_requires_an_approval_record(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            record = Path(tmp) / "record.md"
            record.write_text(
                "\n".join(
                    [
                        "Change ID: SEC-TEST",
                        "Risk class: Credential-affecting",
                        "KS invariants: KS-4",
                        "Rollout flag: none",
                        "Evidence: tests",
                        "Rollback: lock keys",
                        "Residual risk: none",
                        "Owners and roles: sponsor, security, release",
                        "Security approval: reviewer",
                        "Release approval: reviewer",
                        "Review date: 2027-01-01",
                        "Expiry: 2027-02-01",
                    ]
                ),
                encoding="utf-8",
            )
            with mock.patch.dict(
                os.environ, {"DEEPSEEK_API_KEY": "hosted-canary"}, clear=False
            ):
                args = args_for(
                    mode="web",
                    hosted=True,
                    provider="deepseek",
                    provider_key_source="env:DEEPSEEK_API_KEY",
                )
                _ref, channel, error = launch_dsh.prepare_provider_key_source(args, self.config)
                self.assertIsNone(channel)
                self.assertIn("--provider-key-approval", error or "")
                args.provider_key_approval = str(record)
                os.environ["DEEPSEEK_API_KEY"] = "hosted-canary"
                ref, channel, error = launch_dsh.prepare_provider_key_source(args, self.config)
                self.assertIsNone(error)
                self.assertEqual(ref, "DEEPSEEK_API_KEY")
                assert channel is not None
                launch_dsh.close_credential_channel(channel)

    def test_web_child_env_scrubs_declared_provider_keys(self) -> None:
        with mock.patch.dict(
            os.environ, {"DEEPSEEK_API_KEY": "sk-web-canary", "KEEP_ME": "yes"}, clear=True
        ):
            args = args_for(dsh_home=str(self.user_home))
            args.provider_env_refs = ["DEEPSEEK_API_KEY"]
            env = launch_dsh.child_env(args, "web")
        self.assertNotIn("DEEPSEEK_API_KEY", env)
        self.assertEqual(env["KEEP_ME"], "yes")
        with mock.patch.dict(os.environ, {"DEEPSEEK_API_KEY": "sk-headless"}, clear=True):
            env = launch_dsh.child_env(args_for(dsh_home=str(self.user_home)), "headless")
        self.assertEqual(env["DEEPSEEK_API_KEY"], "sk-headless")

    def test_web_ui_config_marks_keys_memory_only(self) -> None:
        row = launch_dsh._ui_row(
            args_for(mode="web", provider="deepseek", dsh_home=str(self.user_home)),
            mock.Mock(argv=["rhobuilder"]),
            self.config,
        )
        self.assertTrue(row["config"]["memoryCredentials"])

    def test_child_env_always_exports_the_resolved_home(self) -> None:
        with mock.patch.dict(os.environ, {"DSH_HOME": str(self.user_home)}, clear=True):
            env = launch_dsh.child_env(args_for(dsh_home=str(self.explicit)), "web")
        self.assertEqual(env["DSH_HOME"], str(self.explicit.resolve()))

    def test_legacy_hint_names_the_other_home_without_values(self) -> None:
        self._store_key(self.legacy, "OPENAI_API_KEY")
        args = args_for(mode="web", dsh_home=str(self.user_home), provider="openai")
        hint = launch_dsh.legacy_key_hint(args, self.config, self.user_home)
        self.assertIn("OPENAI_API_KEY", hint or "")
        self.assertIn("legacy-home", hint or "")
        self.assertNotIn("sk-", hint or "")
        with mock.patch.dict(os.environ, {}, clear=True):
            check = launch_dsh._probe_key(args, self.config, self.user_home)
        self.assertEqual(check.status, "warn")
        self.assertIn("process memory", check.hint or "")
        self.assertNotIn("sk-", check.hint or "")

    def test_check_json_reports_the_home_and_ref_names(self) -> None:
        self._store_key(self.user_home)
        core = [
            "node",
            "dsh",
            "rhobuilder",
            "plugin",
            "ui",
            "skills",
            "python",
            "registry",
            "templates",
        ]
        with mock.patch.dict(os.environ, {}, clear=True), mock.patch.object(
            launch_dsh,
            "run_checks",
            return_value=[launch_dsh.Check(name, "ok", "test") for name in core],
        ), mock.patch.object(launch_dsh, "load_config", return_value=self.config):
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                code = launch_dsh.main(["--check", "--json"])
        self.assertEqual(code, 0)
        payload = json.loads(output.getvalue())
        self.assertEqual(payload["dshHome"], launch_dsh.display_path(self.user_home))
        self.assertEqual(payload["dshHomeSource"], "default")
        self.assertEqual(payload["storedKeyRefs"], ["DEEPSEEK_API_KEY"])
        self.assertNotIn("sk-", output.getvalue())


class ModeTests(unittest.TestCase):
    def setUp(self) -> None:
        self.config = launch_dsh.load_config()

    def core_checks(self) -> list[launch_dsh.Check]:
        names = [
            "node",
            "dsh",
            "rhobuilder",
            "plugin",
            "ui",
            "skills",
            "python",
            "registry",
            "templates",
        ]
        return [launch_dsh.Check(name, "ok", "test") for name in names]

    def full_stack_checks(self) -> list[launch_dsh.Check]:
        return [
            *self.core_checks(),
            launch_dsh.Check("lean", "setup", "lean not found", "install Lean"),
            launch_dsh.Check("lake", "setup", "lake not found", "install lake"),
            launch_dsh.Check("docker", "setup", "docker not found", "install Docker"),
            launch_dsh.Check("devnet", "setup", "devnet is down", "start the devnet"),
        ]

    def test_every_mode_requirement_is_a_real_check_name(self) -> None:
        known = {check.name for check in self.full_stack_checks()}
        for slug, meta in self.config["modes"].items():
            for name in meta.get("requires", []):
                self.assertIn(name, known, f"{slug} requires unknown check {name}")

    def test_every_mode_is_selectable_and_runtime_gaps_are_warnings(self) -> None:
        states = launch_dsh._mode_states(self.config, self.full_stack_checks())
        self.assertTrue(states["vibe"]["available"])
        self.assertEqual(states["vibe"]["missing"], [])
        self.assertTrue(states["sysdev"]["selectable"])
        self.assertTrue(states["sysdev"]["available"])
        self.assertTrue(states["sysdev"]["degraded"])
        self.assertEqual(
            set(states["sysdev"]["missing"]), {"lean", "lake", "docker", "devnet"}
        )
        self.assertTrue(states["end-to-end"]["selectable"])
        self.assertTrue(states["end-to-end"]["degraded"])
        effects = {warning["name"]: warning["effect"] for warning in states["sysdev"]["warnings"]}
        self.assertEqual(effects["devnet"], "not_run")

    def test_check_json_defaults_to_end_to_end_with_warnings(self) -> None:
        output = io.StringIO()
        with mock.patch.object(
            launch_dsh, "run_checks", return_value=self.full_stack_checks()
        ), mock.patch.object(launch_dsh, "load_config", return_value=self.config):
            with contextlib.redirect_stdout(output), mock.patch.dict(
                os.environ, {}, clear=True
            ):
                code = launch_dsh.main(
                    ["--check", "--json", "--dsh-home", "/tmp/rhobuilder-mode-home"]
                )
        self.assertEqual(code, 0)
        payload = json.loads(output.getvalue())
        self.assertEqual(payload["selectedMode"], "end-to-end")
        self.assertEqual(payload["defaultMode"], "end-to-end")
        self.assertEqual(payload["status"], "ok")
        self.assertTrue(payload["degraded"])
        self.assertEqual(payload["setupRequired"], [])
        self.assertNotIn("mode_unavailable", payload)
        self.assertTrue(payload["modes"]["sysdev"]["selectable"])
        self.assertFalse(payload["modes"]["sysdev"]["ready"])

    def test_check_sysdev_exits_zero_and_names_the_warnings(self) -> None:
        output = io.StringIO()
        with mock.patch.object(
            launch_dsh, "run_checks", return_value=self.full_stack_checks()
        ), mock.patch.object(launch_dsh, "load_config", return_value=self.config):
            with contextlib.redirect_stdout(output), mock.patch.dict(
                os.environ, {}, clear=True
            ):
                code = launch_dsh.main(
                    [
                        "--check",
                        "--json",
                        "--work-mode",
                        "sysdev",
                        "--dsh-home",
                        "/tmp/rhobuilder-mode-home",
                    ]
                )
        self.assertEqual(code, 0)
        payload = json.loads(output.getvalue())
        self.assertEqual(payload["status"], "ok")
        self.assertEqual(payload["setupRequired"], [])
        self.assertEqual(payload["selectedMode"], "sysdev")
        self.assertTrue(payload["degraded"])
        self.assertIn("Rholo SysDev selected", payload["modeNotice"])
        self.assertNotIn("locked", payload["modeNotice"].lower())
        names = {warning["name"] for warning in payload["modeWarnings"]}
        self.assertIn("devnet", names)

    def test_a_core_runtime_gap_still_blocks_launch(self) -> None:
        checks = [
            launch_dsh.Check("node", "setup", "node too old", "install Node"),
            *self.core_checks()[1:],
        ]
        states = launch_dsh._mode_states(self.config, checks)
        self.assertTrue(states["vibe"]["selectable"])
        self.assertEqual(states["vibe"]["warnings"][0]["effect"], "blocked")
        output = io.StringIO()
        with mock.patch.object(launch_dsh, "run_checks", return_value=checks), mock.patch.object(
            launch_dsh, "load_config", return_value=self.config
        ):
            with contextlib.redirect_stdout(output), mock.patch.dict(os.environ, {}, clear=True):
                code = launch_dsh.main(
                    ["--check", "--json", "--work-mode", "vibe", "--dsh-home", "/tmp/rhobuilder-mode-home"]
                )
        self.assertEqual(code, 2)
        payload = json.loads(output.getvalue())
        self.assertEqual(payload["status"], "setup_required")
        self.assertEqual(payload["setupRequired"], ["node"])

    def test_ui_row_passes_modes_default_mode_and_docs_root(self) -> None:
        args = args_for(mode="web", work_mode="vibe")
        cli = launch_dsh.Command(["/usr/bin/rhobuilder"], "binary")
        row = launch_dsh._ui_row(args, cli, self.config)
        self.assertEqual(row["config"]["defaults"]["mode"], "vibe")
        self.assertEqual(row["config"]["modes"]["vibe"]["label"], "Vibe coding")
        self.assertIn("DEMO CODE", row["config"]["modes"]["vibe"]["instructions"])
        self.assertTrue(row["config"]["docsRoot"].endswith("docs/book"))

    def test_lean_probe_accepts_the_pinned_version(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            lean = fake_script(
                Path(temporary),
                "lean",
                'echo "Lean (version 4.12.0, x86_64-unknown-linux-gnu)"',
            )
            with mock.patch.object(launch_dsh, "which", return_value=lean):
                check = launch_dsh._probe_lean(args_for(), self.config)
        self.assertEqual(check.status, "ok")
        self.assertEqual(check.required_for, ("sysdev", "end-to-end"))

    def test_docker_probe_reports_a_stopped_daemon(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            docker = fake_script(Path(temporary), "docker", "exit 1")
            with mock.patch.object(launch_dsh, "which", return_value=docker):
                check = launch_dsh._probe_docker(args_for())
        self.assertEqual(check.status, "not_run")
        self.assertIn("Docker", check.hint or "")


class WorkspaceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name) / "checkout"
        self.home = Path(self.temp.name) / "home"
        self.root.mkdir()

    def tearDown(self) -> None:
        self.temp.cleanup()

    def test_first_launch_pins_the_checkout(self) -> None:
        report = launch_dsh.ensure_workspace(self.root, self.home, write=True)
        self.assertTrue(report.changed)
        store = self.home / "storages" / "workspace.json"
        self.assertTrue(store.is_file())
        self.assertEqual(stat.S_IMODE(store.stat().st_mode), 0o600)
        data = launch_dsh._workspace_store(store)
        self.assertEqual(data["unit"], {"name": "workspace", "version": 2})
        record = next(iter(data["tables"]["workspaces"].values()))
        self.assertEqual(record["path"], str(self.root.resolve()))

    def test_existing_default_and_records_are_preserved(self) -> None:
        store = self.home / "storages" / "workspace.json"
        store.parent.mkdir(parents=True)
        data = {
            "unit": {"name": "workspace", "version": 2},
            "global": {
                "initialized": True,
                "defaultWorkspaceId": "keep",
                "workspaceIds": ["keep"],
                "archivedSessionIds": [],
                "pinnedSessionIds": [],
            },
            "tables": {
                "workspaces": {
                    "keep": {
                        "path": str((self.root / "other").resolve()),
                        "title": "other",
                        "sessionIds": [],
                        "createdAt": "2026-01-01T00:00:00.000Z",
                        "updatedAt": "2026-01-01T00:00:00.000Z",
                    }
                }
            },
        }
        (self.root / "other").mkdir()
        store.write_text(json.dumps(data), encoding="utf-8")
        launch_dsh.ensure_workspace(self.root, self.home, write=True)
        after = launch_dsh._workspace_store(store)
        self.assertEqual(after["global"]["defaultWorkspaceId"], "keep")
        self.assertIn("keep", after["tables"]["workspaces"])
        self.assertEqual(len(after["tables"]["workspaces"]), 2)

    def test_second_workspace_is_added_first_without_losing_order(self) -> None:
        launch_dsh.ensure_workspace(self.root, self.home, write=True)
        other = Path(self.temp.name) / "other"
        other.mkdir()
        launch_dsh.ensure_workspace(self.root, self.home, write=True, workspace=other)
        store = self.home / "storages" / "workspace.json"
        data = launch_dsh._workspace_store(store)
        order = data["global"]["workspaceIds"]
        self.assertEqual(len(order), 2)
        default = data["global"]["defaultWorkspaceId"]
        self.assertEqual(data["tables"]["workspaces"][default]["path"], str(other.resolve()))


class ParserTests(unittest.TestCase):
    def test_default_mode_is_none_and_headless_flag_wins(self) -> None:
        args = launch_dsh.parser().parse_intermixed_args([])
        self.assertIsNone(args.mode)
        args = launch_dsh.parser().parse_intermixed_args(
            launch_dsh._argv_with_mode(["--headless", "Design a service"])
        )
        self.assertEqual(args.mode, "headless")
        self.assertEqual(args.task, ["Design a service"])

    def test_check_is_an_escape_hatch(self) -> None:
        args = launch_dsh.parser().parse_intermixed_args(
            launch_dsh._argv_with_mode(["--check"])
        )
        self.assertEqual(args.mode, "check")


class ResolveTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.directory = Path(self.temp.name)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def test_resolve_rhobuilder_prefers_an_executable(self) -> None:
        script = fake_script(
            self.directory,
            "rhobuilder",
            """
case "$*" in
  *"--json version"*) echo '{"features":["wallet-address","wallet-balance-address","wallet-fund-address","wallet-export-keystore"]}' ;;
  *) exit 0 ;;
esac
""".strip(),
        )
        resolved = launch_dsh.resolve_rhobuilder(args_for(rhobuilder=str(script)))
        assert resolved is not None
        self.assertEqual(resolved.kind, "binary")
        self.assertEqual(resolved.argv[0], str(script.resolve()))

    def test_resolve_dsh_prefers_an_executable(self) -> None:
        script = fake_script(self.directory, "dsh", "echo 0.2.2-rc.5")
        resolved = launch_dsh.resolve_dsh(args_for(dsh=str(script)), launch_dsh.load_config())
        assert resolved is not None
        self.assertEqual(resolved.kind, "binary")

    def test_probe_dsh_reads_a_version(self) -> None:
        script = fake_script(self.directory, "dsh", "echo 0.2.2-rc.5")
        check = launch_dsh._probe_dsh(args_for(dsh=str(script)), launch_dsh.load_config())
        self.assertEqual(check.status, "ok")
        self.assertIn("0.2.2-rc.5", check.detail)

    def test_probe_cli_reads_the_json_version(self) -> None:
        payload = (
            '{"schema":"rhobuilder.version/v1","ok":true,"product":"rhobuilder",'
            '"version":"0.1.0","features":["wallet-address","wallet-balance-address",'
            '"wallet-fund-address","wallet-export-keystore"]}'
        )
        script = fake_script(self.directory, "rhobuilder", f"printf '%s' '{payload}'")
        check = launch_dsh._probe_cli(args_for(rhobuilder=str(script)))
        self.assertEqual(check.status, "ok")
        self.assertIn("0.1.0", check.detail)

    def test_probe_cli_rejects_non_json(self) -> None:
        script = fake_script(self.directory, "rhobuilder", "echo nope")
        check = launch_dsh._probe_cli(args_for(rhobuilder=str(script)))
        self.assertEqual(check.status, "fail")

    def test_an_invalid_explicit_path_is_refused(self) -> None:
        missing = self.directory / "not-a-runtime"
        error = launch_dsh.explicit_path_error(args_for(rhobuilder=str(missing)))
        assert error is not None
        self.assertIn("not an executable file", error)
        self.assertIsNone(
            launch_dsh.explicit_path_error(args_for(rhobuilder=None, node=None, dsh=None))
        )

    def test_plugin_launch_probe_checks_syntax_only(self) -> None:
        check = launch_dsh._probe_plugin(args_for(), full=False)
        self.assertEqual(check.status, "ok")


class HostedTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.home = self.root / "home"
        self.workspace = self.root / "workspace"
        self.home.mkdir(mode=0o700)
        self.workspace.mkdir(mode=0o700)
        self.config = launch_dsh.load_config()

    def tearDown(self) -> None:
        self.temp.cleanup()

    def hosted_args(self, **overrides):
        values = {
            "mode": "web",
            "hosted": True,
            "dsh_home": str(self.home),
            "workspace": str(self.workspace),
        }
        values.update(overrides)
        return args_for(**values)

    def test_host_flags_are_forwarded_to_dsh(self) -> None:
        args = self.hosted_args(
            host="127.0.0.1",
            port=3081,
            public_url="https://alice.example/",
            trusted_host=["alice.example", "alice.example:443"],
            tls_cert="/tmp/cert.pem",
            tls_key="/tmp/key.pem",
        )
        argv = launch_dsh._launch_argv(
            args, launch_dsh.Command(["dsh"], "binary"), Path("/tmp/patch.yml"), None
        )
        self.assertEqual(
            argv,
            [
                "dsh",
                "--profile",
                "web",
                "--patch",
                "/tmp/patch.yml",
                "--host",
                "127.0.0.1",
                "--port",
                "3081",
                "--public-url",
                "https://alice.example/",
                "--trusted-host",
                "alice.example",
                "--trusted-host",
                "alice.example:443",
                "--tls-cert",
                "/tmp/cert.pem",
                "--tls-key",
                "/tmp/key.pem",
            ],
        )

    def test_wildcard_host_is_refused(self) -> None:
        for host in ("0.0.0.0", "::", "[::]", "*"):
            problems, _ = launch_dsh.prepare_hosted(
                self.hosted_args(host=host), self.config, create=False
            )
            self.assertTrue(any("wildcard" in problem for problem in problems), host)

    def test_hosted_requires_explicit_home_and_workspace(self) -> None:
        problems, _ = launch_dsh.prepare_hosted(
            self.hosted_args(dsh_home=None), self.config, create=False
        )
        self.assertTrue(any("--dsh-home" in problem for problem in problems))
        problems, _ = launch_dsh.prepare_hosted(
            self.hosted_args(workspace=None), self.config, create=False
        )
        self.assertTrue(any("--workspace" in problem for problem in problems))

    def test_hosted_scrubs_server_wide_provider_keys(self) -> None:
        secret = "sk-test-value"
        with mock.patch.dict(
            os.environ,
            {"DEEPSEEK_API_KEY": secret, "OPENAI_API_KEY": secret},
            clear=False,
        ):
            args = self.hosted_args()
            problems, warnings = launch_dsh.prepare_hosted(
                args, self.config, create=False
            )
            self.assertEqual(problems, [])
            self.assertNotIn("DEEPSEEK_API_KEY", os.environ)
            self.assertNotIn("OPENAI_API_KEY", os.environ)
        self.assertIn("DEEPSEEK_API_KEY", args.hosted_scrubbed_refs)
        self.assertIn("OPENAI_API_KEY", args.hosted_scrubbed_refs)
        self.assertTrue(any("DEEPSEEK_API_KEY" in warning for warning in warnings))
        self.assertFalse(any(secret in warning for warning in warnings))
        env = launch_dsh.child_env(args, "web")
        for ref in launch_dsh._provider_key_refs(self.config):
            self.assertNotIn(ref, env)
        self.assertEqual(env["RHOBUILDER_HOSTED"], "1")

    def test_hosted_refuses_a_foreign_owned_home(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True), mock.patch.object(
            launch_dsh.os, "getuid", return_value=999999
        ):
            problems, _ = launch_dsh.prepare_hosted(
                self.hosted_args(), self.config, create=False
            )
        self.assertTrue(any("owned by uid" in problem for problem in problems))

    def test_hosted_check_reports_the_per_user_home(self) -> None:
        (self.home / ".credentials.yaml").write_text(
            "refs:\n  DEEPSEEK_API_KEY:\n    kind: api-key\n", encoding="utf-8"
        )
        core = [
            "node",
            "dsh",
            "rhobuilder",
            "plugin",
            "ui",
            "skills",
            "python",
            "registry",
            "templates",
        ]
        with mock.patch.dict(
            os.environ, {"DEEPSEEK_API_KEY": "sk-test-value"}, clear=False
        ), mock.patch.object(
            launch_dsh,
            "run_checks",
            return_value=[launch_dsh.Check(name, "ok", "test") for name in core],
        ), mock.patch.object(launch_dsh, "load_config", return_value=self.config):
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                code = launch_dsh.main(
                    [
                        "--check",
                        "--json",
                        "--hosted",
                        "--dsh-home",
                        str(self.home),
                        "--workspace",
                        str(self.workspace),
                    ]
                )
        self.assertEqual(code, 0)
        payload = json.loads(output.getvalue())
        self.assertTrue(payload["hosted"])
        self.assertEqual(payload["storedKeyRefs"], ["DEEPSEEK_API_KEY"])
        self.assertIn("DEEPSEEK_API_KEY", payload["hostedScrubbedRefs"])
        self.assertNotIn("sk-test-value", output.getvalue())

    def test_hosted_patches_stay_in_the_user_home(self) -> None:
        self.assertEqual(
            launch_dsh.patch_dir(self.hosted_args()), self.home.resolve() / "patches"
        )
        self.assertEqual(
            launch_dsh.patch_dir(args_for()), launch_dsh.ROOT / ".dsh" / "patches"
        )

    def test_ui_row_marks_a_hosted_launch(self) -> None:
        rhobuilder = launch_dsh.Command(["/usr/bin/rhobuilder"], "binary")
        hosted = launch_dsh._ui_row(self.hosted_args(), rhobuilder, self.config)
        normal = launch_dsh._ui_row(
            args_for(mode="web"), rhobuilder, self.config
        )
        self.assertTrue(hosted["config"]["hosted"])
        self.assertFalse(normal["config"]["hosted"])


if __name__ == "__main__":
    unittest.main()

class CliResolutionTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.release = self.root / "target" / "release" / "rhobuilder"
        self.debug = self.root / "target" / "debug" / "rhobuilder"
        for path in (self.release, self.debug):
            path.parent.mkdir(parents=True, exist_ok=True)
        fake_script(
            self.release.parent,
            "rhobuilder",
            """
case "$*" in
  *"--json version"*) echo '{"product":"rhobuilder","version":"0.1.0"}' ;;
  *) echo "error: unrecognized subcommand" >&2; exit 2 ;;
esac
""".strip(),
        )
        fake_script(
            self.debug.parent,
            "rhobuilder",
            """
case "$*" in
  *"--json version"*) echo '{"product":"rhobuilder","version":"0.1.0","features":["wallet-address","wallet-balance-address","wallet-fund-address","wallet-export-keystore"]}' ;;
  *) exit 0 ;;
esac
""".strip(),
        )

    def tearDown(self) -> None:
        self.temp.cleanup()

    def test_feature_probe_reads_the_advertised_features(self) -> None:
        cli = launch_dsh.Command([str(self.debug)], "binary")
        features = launch_dsh._cli_feature_probe(cli, args_for())
        self.assertEqual(features, launch_dsh.REQUIRED_CLI_FEATURES)

    def test_choose_cli_skips_a_stale_release_and_names_it(self) -> None:
        def probe(path: Path):
            if path == self.release:
                return False, "missing wallet-export-keystore"
            return True, ""

        chosen, note = launch_dsh._choose_cli([self.release, self.debug], probe)
        self.assertEqual(chosen, self.debug)
        self.assertIn("stale", note)
        self.assertIn("missing wallet-export-keystore", note)

    def test_choose_cli_reports_when_nothing_is_capable(self) -> None:
        chosen, note = launch_dsh._choose_cli(
            [self.release, self.debug], lambda _path: (False, "stale binary")
        )
        self.assertIsNone(chosen)
        self.assertIn("stale binary", note)

    def test_resolve_prefers_the_capable_debug_binary(self) -> None:
        args = args_for()
        with mock.patch.object(launch_dsh, "ROOT", self.root), mock.patch.object(
            launch_dsh, "which", return_value=None
        ), mock.patch.dict(os.environ, {"RHOBUILDER_BIN": ""}):
            cli = launch_dsh.resolve_rhobuilder(args)
            self.assertIsNotNone(cli)
            self.assertEqual(Path(cli.argv[0]), self.debug.resolve())
            self.assertIn("stale", getattr(args, "rhobuilder_note", ""))
            check = launch_dsh._probe_cli(args)
            self.assertEqual(check.status, "warn")
            self.assertIn("stale", check.hint or "")

    def test_explicit_stale_binary_is_refused_with_a_rebuild_hint(self) -> None:
        args = args_for(rhobuilder=str(self.release))
        with mock.patch.object(launch_dsh, "which", return_value=None), mock.patch.dict(
            os.environ, {"RHOBUILDER_BIN": ""}
        ):
            cli = launch_dsh.resolve_rhobuilder(args)
            self.assertIsNone(cli)
            note = getattr(args, "rhobuilder_note", "")
            self.assertIn("not usable", note)
            self.assertIn("cargo build --release", note)
            check = launch_dsh._probe_cli(args)
            self.assertEqual(check.status, "fail")
