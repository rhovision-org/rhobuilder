from __future__ import annotations

import sys
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOLS))

import check_registry  # noqa: E402


class RegistrySchemaTests(unittest.TestCase):
    def test_committed_registry_matches_its_schema(self) -> None:
        result = check_registry.check()
        self.assertTrue(result["ok"], result.get("errors"))

    def test_placeholder_pins_are_never_marked_verified(self) -> None:
        registry = check_registry.load(check_registry.REGISTRY / "primitives.json")
        placeholders = [
            item for item in registry["primitives"]
            if item.get("pinnedCommit") == "TBD-review-required"
        ]
        self.assertTrue(placeholders)
        for item in placeholders:
            self.assertEqual(item.get("status"), "unverified", item.get("id"))

    def test_unknown_primitive_property_fails(self) -> None:
        schema = {
            "type": "object",
            "required": ["id"],
            "properties": {"id": {"type": "string"}},
            "additionalProperties": False,
        }
        errors = check_registry.validate_schema({"id": "x", "extra": 1}, schema)
        self.assertTrue(any("unexpected property 'extra'" in error for error in errors))

    def test_wrong_enum_and_type_fail(self) -> None:
        schema = {
            "type": "object",
            "properties": {"status": {"type": "string", "enum": ["implemented"]}},
        }
        errors = check_registry.validate_schema({"status": "verified"}, schema)
        self.assertTrue(any("not one of" in error for error in errors))
        errors = check_registry.validate_schema({"status": 1}, schema)
        self.assertTrue(any("expected string" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
