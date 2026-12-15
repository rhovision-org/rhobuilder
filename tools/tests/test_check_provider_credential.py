from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import check_provider_credential as check  # noqa: E402

RECORD = """# record
Change ID: SEC-1
Risk class: Credential-affecting
KS invariants: KS-4
Rollout flag: none
Evidence: tests
Rollback: lock keys
Residual risk: none
Owners and roles: sponsor, security, release
Security approval: reviewer
Release approval: reviewer
Review date: 2027-01-01
Expiry: 2027-02-01
"""


class ProviderCredentialTests(unittest.TestCase):
    def tree(self) -> tempfile.TemporaryDirectory:
        root = tempfile.TemporaryDirectory()
        base = Path(root.name)
        secret = base / "alice.provider-key"
        secret.write_text("sk-systemd-canary\n", encoding="utf-8")
        secret.chmod(0o600)
        record = base / "record.md"
        record.write_text(RECORD, encoding="utf-8")
        env = base / "alice.env"
        env.write_text(
            "RHOBUILDER_PORT=32000\n"
            "RHOBUILDER_PROVIDER_KEY_SOURCE=stdin\n"
            f"RHOBUILDER_PROVIDER_KEY_APPROVAL={record}\n",
            encoding="utf-8",
        )
        drop = base / "provider-key.conf"
        drop.write_text(
            f"[Service]\nStandardInput=file:{secret}\n",
            encoding="utf-8",
        )
        return root

    def args(self, base: Path, **overrides):
        values = {
            "secret_file": base / "alice.provider-key",
            "env_file": base / "alice.env",
            "drop_in": base / "provider-key.conf",
            "approval_record": base / "record.md",
            "owner_uid": os.getuid(),
        }
        values.update(overrides)
        return values

    def test_valid_backend_passes(self) -> None:
        with self.tree() as root:
            self.assertEqual(check.check(**self.args(Path(root))), [])

    def test_world_readable_secret_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "alice.provider-key").chmod(0o644)
            errors = check.check(**self.args(base))
        self.assertTrue(any("mode 0600" in error for error in errors))

    def test_secret_in_env_file_or_missing_dropin_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            (base / "alice.env").write_text(
                (base / "alice.env").read_text(encoding="utf-8") + "KEY=sk-systemd-canary\n",
                encoding="utf-8",
            )
            (base / "provider-key.conf").write_text("[Service]\n", encoding="utf-8")
            errors = check.check(**self.args(base))
        self.assertTrue(any("contains the provider key" in error for error in errors))
        self.assertTrue(any("StandardInput=file" in error for error in errors))

    def test_missing_approval_field_fails(self) -> None:
        with self.tree() as root:
            base = Path(root)
            record = base / "record.md"
            record.write_text(RECORD.replace("Rollback: lock keys\n", ""), encoding="utf-8")
            errors = check.check(**self.args(base))
        self.assertTrue(any("missing Rollback" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
