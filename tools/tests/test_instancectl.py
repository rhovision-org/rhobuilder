from __future__ import annotations

import importlib.util
import io
import stat
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
MODULE_PATH = ROOT / "deploy" / "public-hosting" / "instancectl.py"
SPEC = importlib.util.spec_from_file_location("instancectl", MODULE_PATH)
instancectl = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(instancectl)


def fake_systemctl(directory: Path) -> Path:
    path = directory / "systemctl"
    path.write_text(
        "#!/bin/sh\n"
        'printf "%s\\n" "$*" >> "${SYSTEMCTL_LOG}"\n'
        'case "$1" in\n'
        "  is-active) if [ -f \"${SYSTEMCTL_ACTIVE}\" ]; then echo active; exit 0; else echo inactive; exit 3; fi ;;\n"
        "  start) touch \"${SYSTEMCTL_ACTIVE}\"; echo started; exit 0 ;;\n"
        "  stop) rm -f \"${SYSTEMCTL_ACTIVE}\"; echo stopped; exit 0 ;;\n"
        "  *) exit 2 ;;\n"
        "esac\n",
        encoding="utf-8",
    )
    path.chmod(path.stat().st_mode | stat.S_IEXEC)
    return path


class InstancectlTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(self.temp.name)
        self.env_dir = self.base / "env"
        self.env_dir.mkdir()
        self.state_root = self.base / "private"
        self.state_dir = self.state_root / "rhobuilder-instance-alice"
        (self.state_dir / ".rhobuilder").mkdir(parents=True)
        self.url_file = self.state_dir / ".rhobuilder" / "url"
        self.url_file.write_text("http://127.0.0.1:32000/?token=abc\n", encoding="utf-8")
        self.url_file.chmod(0o600)
        self.env_file = self.env_dir / "alice.env"
        self.env_file.write_text(
            "RHOBUILDER_PORT=32000\nRHOBUILDER_PUBLIC_URL=http://studio.test\n",
            encoding="utf-8",
        )
        self.env_file.chmod(0o600)
        self.systemctl = fake_systemctl(self.base)
        self.log = self.base / "systemctl.log"
        self.active = self.base / "active"
        self.original = dict(__import__("os").environ)
        __import__("os").environ["SYSTEMCTL_LOG"] = str(self.log)
        __import__("os").environ["SYSTEMCTL_ACTIVE"] = str(self.active)

    def test_env_file_group_readable_is_refused(self) -> None:
        self.env_file.chmod(0o644)
        code = instancectl.run(["start", "alice"], env_dir=self.env_dir, systemctl=self.systemctl)
        self.assertEqual(code, 3)

    def tearDown(self) -> None:
        import os

        os.environ.clear()
        os.environ.update(self.original)
        self.temp.cleanup()

    def run_helper(self, action: str, user: str = "alice", **kwargs):
        return instancectl.run(
            [action, user],
            env_dir=self.env_dir,
            systemctl=str(self.systemctl),
            state_root=self.state_root,
            **kwargs,
        )

    # @access:T-HOST-11
    def test_start_status_stop_use_the_fixed_unit_only(self) -> None:
        self.assertEqual(self.run_helper("status"), 3)
        self.assertEqual(self.run_helper("start"), 0)
        self.assertIn("start rhobuilder-public-instance@alice.service", self.log.read_text())
        self.assertEqual(self.run_helper("status"), 0)
        self.assertEqual(self.run_helper("stop"), 0)
        self.assertEqual(self.run_helper("status"), 3)
        text = self.log.read_text()
        self.assertIn("stop rhobuilder-public-instance@alice.service", text)
        self.assertNotIn(";", text)

    def test_only_allowed_actions_and_ids_are_accepted(self) -> None:
        self.assertEqual(self.run_helper("restart"), 2)
        self.assertEqual(self.run_helper("provision"), 2)
        self.assertEqual(self.run_helper("start", "Alice"), 2)
        self.assertEqual(self.run_helper("start", "../alice"), 2)
        self.assertEqual(self.run_helper("start", "alice;id"), 2)
        self.assertEqual(self.run_helper("start", "a" * 33), 2)
        self.assertEqual(self.run_helper("start", "missing"), 3)
        self.assertFalse(self.log.exists())

    def test_env_file_symlink_is_refused(self) -> None:
        other = self.env_dir / "other.env"
        other.write_text(self.env_file.read_text(), encoding="utf-8")
        self.env_file.unlink()
        self.env_file.symlink_to(other)
        self.assertEqual(self.run_helper("url"), 3)

    def test_url_returns_the_launch_url_and_validates_paths(self) -> None:
        buffer = io.StringIO()
        with redirect_stdout(buffer):
            self.assertEqual(self.run_helper("url"), 0)
        self.assertEqual(buffer.getvalue().strip(), "http://127.0.0.1:32000/?token=abc")

        self.url_file.write_text("javascript:alert(1)\n", encoding="utf-8")
        self.assertEqual(self.run_helper("url"), 3)

        self.url_file.unlink()
        target = self.base / "target-url"
        target.write_text("http://127.0.0.1:1/?token=x\n", encoding="utf-8")
        self.url_file.symlink_to(target)
        self.assertEqual(self.run_helper("url"), 3)
        self.url_file.unlink()

        # The URL location is fixed by the helper's state root; an env file cannot
        # redirect it to another path.
        self.env_file.write_text(
            f"RHOBUILDER_DSH_HOME={self.base}/escape/.dsh\n", encoding="utf-8"
        )
        self.assertEqual(self.run_helper("url"), 3)
        self.url_file.write_text("http://127.0.0.1:32000/?token=abc\n", encoding="utf-8")
        self.url_file.chmod(0o600)
        self.assertEqual(self.run_helper("url"), 0)

    def test_sudoers_and_config_agree_with_the_helper_contract(self) -> None:
        sudoers = (ROOT / "deploy/public-hosting/sudoers.example").read_text(encoding="utf-8")
        for action in instancectl.ACTIONS:
            self.assertIn(f"/usr/local/libexec/rhobuilder-instancectl {action} *", sudoers)
        self.assertEqual(len([line for line in sudoers.splitlines() if line.startswith("rhobuilder-public ")]), 4)
        config_example = (ROOT / "deploy/public-hosting/public.json.example").read_text(
            encoding="utf-8"
        )
        self.assertIn("/usr/local/libexec/rhobuilder-instancectl", config_example)
        self.assertIn("/var/lib/rhobuilder-public/accounts", config_example)


if __name__ == "__main__":
    unittest.main()
