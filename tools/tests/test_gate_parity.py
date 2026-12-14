from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
FIXTURE = ROOT / "fixtures/formal/obligation-parity.json"
SCRIPT = ROOT / "gates/check_obligations.py"


class ObligationParityTests(unittest.TestCase):
    def test_python_gate_matches_shared_golden_vectors(self) -> None:
        cases = json.loads(FIXTURE.read_text(encoding="utf-8"))["cases"]
        for case in cases:
            with tempfile.TemporaryDirectory() as temporary:
                project = Path(temporary)
                flows = project / "spec/flows"
                lean = project / "spec/lean"
                flows.mkdir(parents=True)
                lean.mkdir(parents=True)
                (flows / "core.yaml").write_text(json.dumps(case["flows"]), encoding="utf-8")
                for name, text in case["lean"].items():
                    (lean / name).write_text(text, encoding="utf-8")
                args = [sys.executable, str(SCRIPT), "--project", str(project)]
                if case["strict"]:
                    args.append("--strict")
                proc = subprocess.run(args, capture_output=True, text=True, check=False)
                self.assertEqual(
                    proc.returncode == 0,
                    case["ok"],
                    f"{case['name']}: {proc.stdout}{proc.stderr}",
                )


if __name__ == "__main__":
    unittest.main()
