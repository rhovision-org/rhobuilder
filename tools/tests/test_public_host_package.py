from __future__ import annotations

import sys
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import package_release  # noqa: E402

REQUIRED = [
    "launch-local.sh",
    "deploy-public.sh",
    "deploy/public-hosting/run-control-plane.sh",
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
]


class PublicHostingPackageTests(unittest.TestCase):
    # @access:T-HOST-12
    def test_release_includes_public_hosting_artifacts(self) -> None:
        root = package_release.ROOT
        included = {
            path.relative_to(root).as_posix() for path in package_release.included_files()
        }
        for name in REQUIRED:
            self.assertIn(name, included, f"{name} is missing from the release package")
        for name in [
            "launch-local.sh",
            "deploy-public.sh",
            "deploy/public-hosting/run-control-plane.sh",
            "launch-rhobuilder-public.sh",
            "deploy/public-hosting/install.sh",
            "deploy/public-hosting/instancectl.py",
            "deploy/public-hosting/admin.mjs",
        "deploy/public-hosting/migrate.mjs",
                                    "deploy/hosting/run.sh",
        ]:
            path = root / name
            self.assertTrue(path.is_file(), f"{name} is missing")
            self.assertNotEqual(path.stat().st_mode & 0o111, 0, f"{name} is not executable")
        self.assertIn("launch-local.sh", package_release.FILES)
        self.assertIn("deploy-public.sh", package_release.FILES)


if __name__ == "__main__":
    unittest.main()
