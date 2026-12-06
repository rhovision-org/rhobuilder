"""Guard current UI docs against the pre-red-team mode model and known copy drift.

Historical review pages are exempt; this checks the pages a user is sent to today.
"""

from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
DOCS = ROOT / "docs" / "src"

CURRENT_PAGES = [
    ROOT / "README.md",
    DOCS / "index.md",
    DOCS / "start.md",
    DOCS / "ui.md",
    DOCS / "faq.md",
    DOCS / "install.md",
    DOCS / "command-reference.md",
    DOCS / "glossary.md",
    DOCS / "modes.md",
    DOCS / "dsh.md",
    DOCS / "troubleshooting.md",
    DOCS / "devnet.md",
    DOCS / "architecture.md",
]

MODE_LOCK = [
    re.compile(
        r"\b(?:locks?|locked)\b[^\n]*(?:SysDev|End-to-end|those modes|the modes|a mode)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:SysDev|End-to-end|those modes|the modes)[^\n]*\b(?:is|are)\s+locked\b",
        re.IGNORECASE,
    ),
]

VIBE_DOWNGRADE = [
    re.compile(r"\bstarts?\s+(?:as|in)\s+Vibe\b", re.IGNORECASE),
    re.compile(r"\bfalls?\s+back\s+to\s+Vibe\b", re.IGNORECASE),
    re.compile(r"\bsilently\s+(?:switches?|downgrades?)\s+to\s+Vibe\b", re.IGNORECASE),
    re.compile(r"selectedMode[^\n]*defaults to Vibe", re.IGNORECASE),
]


def text(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def fixture_slugs() -> list[str]:
    slugs = []
    for path in sorted((ROOT / "fixtures" / "designs").glob("*.json")):
        try:
            document = json.loads(text(path))
        except json.JSONDecodeError:
            continue
        slug = document.get("app", {}).get("slug")
        if slug:
            slugs.append(str(slug))
    return slugs


class UiDocsTests(unittest.TestCase):
    def test_current_pages_do_not_lock_modes(self) -> None:
        for page in CURRENT_PAGES:
            body = text(page)
            for pattern in MODE_LOCK:
                self.assertIsNone(
                    pattern.search(body),
                    f"{page.relative_to(ROOT)} describes a mode as locked: {pattern.pattern}",
                )

    def test_current_pages_do_not_downgrade_to_vibe(self) -> None:
        for page in CURRENT_PAGES:
            for line in text(page).splitlines():
                if re.search(
                    r"\b(?:never|not)\b[^\n]*"
                    r"\b(?:falls?\s+back|silently\s+(?:switches?|downgrades?))\b",
                    line,
                    re.IGNORECASE,
                ):
                    continue
                for pattern in VIBE_DOWNGRADE:
                    self.assertIsNone(
                        pattern.search(line),
                        f"{page.relative_to(ROOT)} claims a Vibe downgrade: {pattern.pattern}",
                    )

    def test_ui_tour_names_every_fixture(self) -> None:
        tour = text(DOCS / "ui.md")
        slugs = fixture_slugs()
        self.assertTrue(slugs)
        for slug in slugs:
            self.assertIn(slug, tour, f"ui.md does not name the {slug} fixture")

    def test_ui_tour_uses_real_labels_and_handoff(self) -> None:
        tour = text(DOCS / "ui.md")
        self.assertNotIn("Not running", tour)
        self.assertIn("Ready with warnings", tour)
        self.assertNotIn("keygen/fund/install/deploy/baseline", tour)

    def test_fitness_review_is_historical_and_current(self) -> None:
        body = text(DOCS / "review" / "non-technical-fitness.md")
        self.assertIn("historical acceptance evidence", body)
        self.assertNotIn(
            "It must not write code, apply a scaffold, sign, fund, hold keys or execute deploys",
            body,
        )
        self.assertIn("agents/deepseek/skills/rhobuilder-build.md", body)

    def test_readme_does_not_call_modes_gated(self) -> None:
        self.assertNotIn("gated work modes", text(ROOT / "README.md"))

    def test_faq_names_the_current_wallet_boundary(self) -> None:
        body = text(DOCS / "faq.md")
        self.assertIn("never holds a plaintext signing key", body)
        self.assertIn("planned, explicitly confirmed", body)
        self.assertNotIn("it never\nwrites code, a scaffold, a key or a deploy", body)


if __name__ == "__main__":
    unittest.main()
