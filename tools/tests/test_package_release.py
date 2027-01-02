from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import package_release  # noqa: E402

REQUIRED = [
    "registry/primitives.json",
    "templates/dapp/common/Makefile",
    "skills.toml",
    "docs/book/index.html",
    "docs/book/manual.html",
    "docs/book/modes.html",
    "agents/deepseek/plugin/index.js",
    "agents/deepseek/ui/index.js",
    "agents/deepseek/ui/wallet-session.mjs",
    "deploy/public-hosting/src/instance-state.mjs",
    "state/registry.json",
    "tools/check_state_model.py",
    "tools/launch_dsh.py",
    "tools/devnet.py",
    "tools/launch-rhobuilder.sh",
    "launch-local.sh",
    "deploy-public.sh",
    "launch-rhobuilder-public.sh",
    "deploy/hosting/run.sh",
    "deploy/public-hosting/src/server.mjs",
    "deploy/public-hosting/src/launch-check.mjs",
    "deploy/public-hosting/src/accounts.mjs",
    "deploy/public-hosting/src/admins.mjs",
    "deploy/public-hosting/src/settings.mjs",
    "deploy/public-hosting/src/feedback.mjs",
    "deploy/public-hosting/src/runtime-env.mjs",
    "deploy/public-hosting/src/sessions.mjs",
    "deploy/public-hosting/admin.mjs",
        "deploy/public-hosting/migrate.mjs",
                            "deploy/public-hosting/instancectl.py",
    "deploy/public-hosting/install.sh",
    "deploy/public-hosting/public.json.example",
    "deploy/public-hosting/nginx.conf.example",
    "deploy/public-hosting/sudoers.example",
    "deploy/public-hosting/systemd/rhobuilder-public.service",
    "deploy/public-hosting/systemd/rhobuilder-public-instance@.service",
    "deploy/public-hosting/run-control-plane.sh",
]
EXECUTABLE = [
    "launch-local.sh",
    "deploy-public.sh",
    "launch-rhobuilder-public.sh",
    "deploy/public-hosting/run-control-plane.sh",
    "deploy/public-hosting/install.sh",
    "deploy/public-hosting/instancectl.py",
    "deploy/public-hosting/admin.mjs",
        "deploy/public-hosting/migrate.mjs",
                            "deploy/hosting/run.sh",
]


class PackageLayoutTests(unittest.TestCase):
    def tree(self) -> tempfile.TemporaryDirectory:
        root = tempfile.TemporaryDirectory()
        base = Path(root.name)
        for name in REQUIRED:
            path = base / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("fixture\n", encoding="utf-8")
        for name in EXECUTABLE:
            (base / name).chmod(0o755)
        patcher = mock.patch.object(package_release, "ROOT", base)
        patcher.start()
        self.addCleanup(patcher.stop)
        return root

    def test_matching_layout_passes(self) -> None:
        with self.tree():
            self.assertEqual(package_release.check_layout(), [])

    def test_missing_launcher_fails(self) -> None:
        with self.tree() as root:
            (Path(root) / "launch-local.sh").unlink()
            errors = package_release.check_layout()
        self.assertTrue(any("missing launch-local.sh" in error for error in errors))

    def test_non_executable_launcher_fails(self) -> None:
        with self.tree() as root:
            (Path(root) / "deploy-public.sh").chmod(0o644)
            errors = package_release.check_layout()
        self.assertTrue(any("deploy-public.sh is not executable" in error for error in errors))

    def test_machine_local_path_fails(self) -> None:
        with self.tree() as root:
            (Path(root) / "tools/extra.py").write_text(
                "path = " + repr("/home/" + "pat" + "rick/secret") + "\n", encoding="utf-8"
            )
            errors = package_release.check_layout()
        self.assertTrue(any("machine-local path" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
