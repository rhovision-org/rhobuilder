from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import sdk_signing_test  # noqa: E402

REV = "a" * 40
OTHER = "b" * 40
COMPLETE_LISTING = "\n".join(
    f"{name}: test"
    for names in (
        (
            "a_wrong_pinned_genesis_is_refused_before_posting",
            "a_legacy_cache_entry_is_refused_under_d1",
            "a_d1_cached_replay_rechecks_the_node_genesis",
        ),
        ("a_cached_retry_stays_on_its_pinned_node",),
    )
    for name in names
) + "\n"


class FakeRunner:
    def __init__(self, source_rev: str = REV, listed: str = "", run_code: int = 0) -> None:
        self.source_rev = source_rev
        self.listed = listed
        self.run_code = run_code
        self.calls: list[list[str]] = []

    def __call__(self, argv, root, env):
        self.calls.append(argv)
        if argv[1] == "metadata":
            payload = {
                "packages": [
                    {
                        "name": "rcash-sdk",
                        "source": f"git+https://example.test/r-cash?rev={self.source_rev}#{self.source_rev}",
                        "manifest_path": "/checkout/crates/rcash-sdk/Cargo.toml",
                    }
                ]
            }
            return subprocess.CompletedProcess(argv, 0, json.dumps(payload), "")
        if "--list" in argv:
            return subprocess.CompletedProcess(argv, 0, self.listed, "")
        return subprocess.CompletedProcess(argv, self.run_code, "", "")


class SdkSigningTest(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        (self.root / "registry").mkdir()
        (self.root / "registry" / "pins.json").write_text(
            json.dumps({"sdk": {"r-cash": {"rev": REV}}}), encoding="utf-8"
        )

    def tearDown(self) -> None:
        self.temp.cleanup()

    def test_count_listed_counts_tests_only(self) -> None:
        output = "alpha: test\nbeta: test\n\n2 tests, 0 benchmarks\n"
        self.assertEqual(sdk_signing_test.count_listed(output), 2)

    def test_rev_mismatch_fails_before_listing(self) -> None:
        runner = FakeRunner(source_rev=OTHER)
        code, report = sdk_signing_test.evaluate(self.root, runner=runner)
        self.assertEqual(code, 1)
        self.assertIn("expected rev", report["error"])
        self.assertEqual(len(runner.calls), 1)

    def test_zero_collected_tests_fail(self) -> None:
        runner = FakeRunner(listed="0 tests, 0 benchmarks\n")
        code, report = sdk_signing_test.evaluate(self.root, check_only=True, runner=runner)
        self.assertEqual(code, 1)
        self.assertIn("zero tests", report["error"])

    def test_missing_required_safety_test_fails(self) -> None:
        runner = FakeRunner(listed="alpha: test\n")
        code, report = sdk_signing_test.evaluate(self.root, check_only=True, runner=runner)
        self.assertEqual(code, 1)
        self.assertIn("missing required tests", report["error"])

    def test_check_only_lists_without_running(self) -> None:
        runner = FakeRunner(listed=COMPLETE_LISTING)
        code, report = sdk_signing_test.evaluate(self.root, check_only=True, runner=runner)
        self.assertEqual(code, 0)
        self.assertEqual(report["tests"], 8)
        self.assertEqual(report["status"], "pass")
        self.assertEqual(len(runner.calls), 3)

    def test_failed_tests_are_a_failure(self) -> None:
        runner = FakeRunner(listed=COMPLETE_LISTING, run_code=1)
        code, report = sdk_signing_test.evaluate(self.root, runner=runner)
        self.assertEqual(code, 1)
        self.assertIn("tests failed", report["error"])

    def test_a_clean_run_passes(self) -> None:
        runner = FakeRunner(listed=COMPLETE_LISTING, run_code=0)
        code, report = sdk_signing_test.evaluate(self.root, runner=runner)
        self.assertEqual(code, 0)
        self.assertTrue(report["ok"])
        self.assertEqual(len(runner.calls), 5)


if __name__ == "__main__":
    unittest.main()
