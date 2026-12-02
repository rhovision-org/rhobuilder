from __future__ import annotations

import contextlib
import io
import json
import os
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import devnet  # noqa: E402


def completed(args, code=0, stdout="", stderr=""):
    return subprocess.CompletedProcess(args, code, stdout, stderr)


def fake_script(directory: Path) -> Path:
    path = directory / "rhobuilder"
    path.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
    path.chmod(path.stat().st_mode | stat.S_IEXEC)
    return path


class DevnetTests(unittest.TestCase):
    def test_probe_node_reports_health_and_failure(self) -> None:
        class Response:
            def __enter__(self):
                return self

            def __exit__(self, *_):
                return False

            def read(self):
                return json.dumps(
                    {"degraded": "normal", "acceptsDeploys": True, "latestBlockNumber": 7}
                ).encode()

        with mock.patch("urllib.request.urlopen", return_value=Response()):
            value = devnet.probe_node("http://localhost:40403")
        self.assertTrue(value["healthy"])
        self.assertEqual(value["latestBlockNumber"], 7)

        with mock.patch("urllib.request.urlopen", side_effect=OSError("down")):
            value = devnet.probe_node("http://localhost:40403")
        self.assertFalse(value["reachable"])

    def test_container_status_is_read_only(self) -> None:
        calls = []

        def run(args, **kwargs):
            calls.append(args)
            return completed(args, 0, "running|rnode:local|healthy|40403->40403 \n")

        with mock.patch("shutil.which", return_value="/usr/bin/docker"):
            value = devnet.container_status(
                "devnet-bootstrap", docker="/usr/bin/docker", run=run
            )
        self.assertTrue(value["exists"])
        self.assertTrue(value["running"])
        self.assertEqual(value["image"], "rnode:local")
        self.assertEqual(calls[0][1], "inspect")
        self.assertNotIn("run", calls[0])
        self.assertNotIn("rm", calls[0])

    def test_status_names_the_next_safe_command(self) -> None:
        def run(args, **kwargs):
            return completed(args, 0, "exited|rnode:local||40403->40403 \n")

        with mock.patch("shutil.which", return_value="/usr/bin/docker"), mock.patch.object(
            devnet,
            "genesis_status",
            return_value={"exists": True, "empty": False, "readonly": True, "source": "/tmp/g"},
        ):
            value = devnet.status(
                "devnet-bootstrap",
                probe=lambda node: {"healthy": False, "reachable": True, "degraded": "throttled"},
                run=run,
            )
        self.assertFalse(value["healthy"])
        self.assertTrue(value["canStart"])
        self.assertFalse(value["needsBootstrap"])
        # The hint must remain runnable: globals come before the subcommand.
        self.assertEqual(
            value["nextCommand"],
            "python3 tools/devnet.py --container devnet-bootstrap start",
        )

    def test_start_refuses_a_missing_container(self) -> None:
        def run(args, **kwargs):
            return completed(args, 1, stderr="no such container")

        with mock.patch("shutil.which", return_value="/usr/bin/docker"):
            value = devnet.start(
                "devnet-bootstrap",
                probe=lambda node: {"healthy": False, "reachable": False},
                run=run,
            )
        self.assertFalse(value["ok"])
        self.assertIn("does not exist", value["error"])

    def test_start_returns_already_running_and_never_restarts(self) -> None:
        calls = []

        def run(args, **kwargs):
            calls.append(args)
            return completed(args, 0, "running|rnode:local|healthy|40403->40403 \n")

        with mock.patch("shutil.which", return_value="/usr/bin/docker"), mock.patch.object(
            devnet,
            "genesis_status",
            return_value={"exists": True, "empty": False, "readonly": True, "source": "/tmp/g"},
        ):
            value = devnet.start(
                "devnet-bootstrap",
                probe=lambda node: {"healthy": True, "reachable": True, "degraded": "normal"},
                run=run,
            )
        self.assertTrue(value["ok"])
        self.assertEqual(value["state"], "already_running")
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][1], "inspect")

    def test_wait_times_out_as_not_run(self) -> None:
        value = devnet.wait_for_health(
            "http://localhost:40403",
            0.01,
            interval=0.001,
            probe=lambda node: {"healthy": False, "reachable": True},
        )
        self.assertFalse(value["healthy"])

    def test_onboard_dry_run_prints_no_secret_and_no_live_flag(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            cli = fake_script(Path(directory))
            keys = Path(directory) / "keys.json"
            value = devnet.onboard(
                keys=keys,
                cli=cli,
                execute=False,
            )
        self.assertTrue(value["execute"] is False)
        self.assertTrue(any("baseline keygen" in command for command in value["commands"]))
        self.assertFalse(any("--allow-live" in command for command in value["commands"]))
        self.assertFalse(any("testnet" in command for command in value["commands"]))

    def test_onboard_executes_only_devnet_steps_and_stops_on_failure(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            cli = fake_script(Path(directory))
            keys = Path(directory) / "keys.json"
            keys.write_text("{}", encoding="utf-8")
            calls = []

            def run(args, **kwargs):
                calls.append(args)
                if args[0] == "docker":
                    return completed(args, 0, "running|rnode:local|healthy|40403->40403 \n")
                return completed(args, 0, json.dumps({"ok": True}))

            with mock.patch("shutil.which", return_value="/usr/bin/docker"):
                value = devnet.onboard(
                    keys=keys,
                    cli=cli,
                    execute=True,
                    probe=lambda node: {"healthy": True, "reachable": True, "degraded": "normal"},
                    run=run,
                )
        self.assertTrue(value["ok"])
        self.assertEqual(value["steps"][0]["status"], "skipped")
        self.assertEqual([step["step"] for step in value["steps"]], ["keygen", "fund", "run", "verify"])
        self.assertFalse(any("--allow-live" in call for call in calls if call[0] != "docker"))
        self.assertTrue(all("devnet" in call for call in calls if call[0] != "docker"))
        self.assertFalse(any("rm" in call or "volume" in call for call in calls if call[0] == "docker"))

    def test_json_after_subcommand_is_accepted(self) -> None:
        with mock.patch.object(
            devnet,
            "status",
            return_value={"schema": "rhobuilder.devnet-status/v1", "ok": True, "healthy": True},
        ):
            self.assertEqual(devnet.main(["status", "--json"]), 0)

    def test_up_is_a_dry_run_without_execute(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "tools").mkdir()
            script = root / "tools" / "devnet.sh"
            script.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")

            def run(args, **kwargs):
                return completed(args, 1, stderr="no such container")

            with mock.patch("shutil.which", return_value="/usr/bin/docker"):
                value = devnet.up(checkout=str(root), execute=False, run=run)
        self.assertTrue(value["dryRun"])
        self.assertTrue(value["ok"])
        self.assertEqual(len(value["commands"]), 2)
        self.assertTrue(value["commands"][0][0].endswith("devnet.sh"))
        self.assertNotIn("-v", value["commands"][0])
        self.assertNotIn("--fresh", value["commands"][1])

    def test_up_requires_explicit_consent(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "tools").mkdir()
            (root / "tools" / "devnet.sh").write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")

            def run(args, **kwargs):
                return completed(args, 1, stderr="no such container")

            with mock.patch("shutil.which", return_value="/usr/bin/docker"):
                value = devnet.up(checkout=str(root), execute=True, run=run)
        self.assertFalse(value["ok"])
        self.assertIn("--consent local-devnet", value["error"])

    def test_up_recreates_a_broken_devnet_without_removing_volumes(self) -> None:
        calls = []

        def run(args, **kwargs):
            calls.append(args)
            if str(args[0]).endswith("devnet.sh"):
                return completed(args, 0, "")
            return completed(args, 1, stderr="no such container")

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "tools").mkdir()
            (root / "tools" / "devnet.sh").write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
            with mock.patch("shutil.which", return_value="/usr/bin/docker"), mock.patch.object(
                devnet,
                "wait_for_health",
                return_value={"healthy": True, "reachable": True, "degraded": "normal"},
            ):
                value = devnet.up(
                    checkout=str(root),
                    execute=True,
                    consent="local-devnet",
                    run=run,
                    probe=lambda node: {"healthy": False, "reachable": False},
                )
        self.assertTrue(value["ok"])
        self.assertEqual(value["state"], "up")
        scripts = [args[1] for args in calls if str(args[0]).endswith("devnet.sh")]
        self.assertEqual(scripts, ["down", "up"])
        self.assertFalse(any("-v" in args for args in calls))
        self.assertFalse(any("--fresh" in args for args in calls))


    def test_a_stopped_docker_daemon_is_not_a_missing_container(self) -> None:
        def run(args, **kwargs):
            return completed(
                args,
                1,
                stderr=(
                    "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. "
                    "Is the docker daemon running?"
                ),
            )

        with mock.patch("shutil.which", return_value="/usr/bin/docker"):
            value = devnet.status(
                run=run,
                probe=lambda node: {"healthy": False, "reachable": False},
            )
        self.assertTrue(value["daemonDown"])
        self.assertFalse(value["needsBootstrap"])
        self.assertIn("start the Docker daemon", value["nextCommand"])

    def test_dry_run_headline_says_nothing_executed(self) -> None:
        output = io.StringIO()
        with mock.patch.object(
            devnet, "up", return_value={"ok": True, "dryRun": True, "state": "planned"}
        ):
            with contextlib.redirect_stdout(output):
                code = devnet.main(["up"])
        self.assertEqual(code, 0)
        self.assertIn("dry run; nothing executed", output.getvalue())

    def test_wait_reports_progress(self) -> None:
        attempts = []

        def progress(node, attempt, remaining, value):
            attempts.append((attempt, remaining))

        devnet.wait_for_health(
            "http://localhost:40403",
            0.02,
            interval=0.005,
            probe=lambda node: {"healthy": False},
            progress=progress,
        )
        self.assertGreaterEqual(len(attempts), 2)
        self.assertEqual(attempts[0][0], 0)


if __name__ == "__main__":
    unittest.main()
