from __future__ import annotations

import os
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
        "with_mcp": False,
        "no_mcp": True,
        "headless": False,
        "web": False,
        "no_ui": False,
        "port": None,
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
            "nextCommand": "python3 tools/devnet.py start --container devnet-bootstrap",
        }
        with mock.patch.object(launch_dsh.devnet, "status", return_value=down):
            check = launch_dsh._probe_devnet(args_for())
        self.assertEqual(check.status, "setup")
        self.assertIn("devnet.py start", check.hint or "")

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

    def test_probe_key_reads_the_store(self) -> None:
        (self.home / ".credentials.yaml").write_text(
            "refs:\n  DEEPSEEK_API_KEY:\n    kind: api-key\n", encoding="utf-8"
        )
        with mock.patch.dict(os.environ, {}, clear=True):
            check = launch_dsh._probe_key(
                args_for(mode="headless", provider="deepseek"), self.config, self.home
            )
        self.assertEqual(check.status, "ok")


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
        script = fake_script(self.directory, "rhobuilder", "exit 0")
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
        payload = '{"schema":"rhobuilder.version/v1","ok":true,"product":"rhobuilder","version":"0.1.0"}'
        script = fake_script(self.directory, "rhobuilder", f"printf '%s' '{payload}'")
        check = launch_dsh._probe_cli(args_for(rhobuilder=str(script)))
        self.assertEqual(check.status, "ok")
        self.assertIn("0.1.0", check.detail)

    def test_probe_cli_rejects_non_json(self) -> None:
        script = fake_script(self.directory, "rhobuilder", "echo nope")
        check = launch_dsh._probe_cli(args_for(rhobuilder=str(script)))
        self.assertEqual(check.status, "fail")


if __name__ == "__main__":
    unittest.main()
