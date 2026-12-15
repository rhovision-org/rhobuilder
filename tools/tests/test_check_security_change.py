from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import check_security_change as check  # noqa: E402

RECORD = """# Change
Change ID: SEC-1
Risk class: Credential-affecting
KS invariants: KS-1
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


class SecurityChangeTests(unittest.TestCase):
    def repo(self) -> tempfile.TemporaryDirectory:
        root = tempfile.TemporaryDirectory()
        base = Path(root.name)
        subprocess.run(["git", "init", "-q"], cwd=base, check=True)
        subprocess.run(["git", "config", "user.email", "test@example.com"], cwd=base, check=True)
        subprocess.run(["git", "config", "user.name", "Test"], cwd=base, check=True)
        (base / "README.md").write_text("base\n", encoding="utf-8")
        (base / "deploy").mkdir()
        (base / "deploy/app.txt").write_text("base\n", encoding="utf-8")
        subprocess.run(["git", "add", "."], cwd=base, check=True)
        subprocess.run(["git", "commit", "-qm", "base"], cwd=base, check=True)
        return root

    def commit(self, root: Path, files: dict[str, str], message: str) -> None:
        for name, text in files.items():
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
        subprocess.run(["git", "add", "."], cwd=root, check=True)
        subprocess.run(["git", "commit", "-qm", message], cwd=root, check=True)

    def test_sensitive_change_requires_a_security_record(self) -> None:
        with self.repo() as root:
            r = Path(root)
            self.commit(r, {"deploy/app.txt": "changed\n"}, "sensitive")
            errors = check.check_change(
                check.changed_files(r, "HEAD~1", "HEAD", False), r
            )
        self.assertTrue(any("without a changes/security" in error for error in errors))

    def test_a_valid_record_allows_the_change(self) -> None:
        with self.repo() as root:
            r = Path(root)
            self.commit(
                r,
                {"deploy/app.txt": "changed\n", "changes/security/1.md": RECORD},
                "sensitive with record",
            )
            errors = check.check_change(
                check.changed_files(r, "HEAD~1", "HEAD", False), r
            )
        self.assertEqual(errors, [])

    def test_routine_change_needs_no_record(self) -> None:
        with self.repo() as root:
            r = Path(root)
            self.commit(r, {"README.md": "changed\n"}, "docs")
            errors = check.check_change(
                check.changed_files(r, "HEAD~1", "HEAD", False), r
            )
        self.assertEqual(errors, [])

    def test_incomplete_record_fails(self) -> None:
        with self.repo() as root:
            r = Path(root)
            broken = RECORD.replace("Rollback: lock keys\n", "")
            self.commit(
                r,
                {"deploy/app.txt": "changed\n", "changes/security/1.md": broken},
                "incomplete",
            )
            errors = check.check_change(
                check.changed_files(r, "HEAD~1", "HEAD", False), r
            )
        self.assertTrue(any("missing Rollback" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
