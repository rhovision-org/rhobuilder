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

    def test_current_testnet_profile_does_not_promote_a_release_to_install_or_approval(self) -> None:
        net = check_registry.load(check_registry.REGISTRY / "networks/testnet.json")
        release = check_registry.load(check_registry.REGISTRY / "networks/testnet.release.json")
        historical = check_registry.load(check_registry.REGISTRY / "networks/history/testnet-c21611d1.release.json")
        install = check_registry.load(check_registry.REGISTRY / "install/testnet.json")
        template = check_registry.load(check_registry.REGISTRY / "campaigns/testnet.template.json")
        self.assertEqual(net["networkId"], "testnet-b8ff68fc33437e42")
        self.assertEqual(net["genesisBlockHash"], "b8ff68fc33437e42528a340d8e69b13ccc4fc6be25b6bb8848362d7e77e38919")
        self.assertEqual(release["sourceSha"], "9c108dc299905992e50d0410cd645ef9009185f5")
        self.assertEqual(release["binarySha256"], "2cafbcd5760ef6ffc97051e26d7d5ef4035e22c4b2436630b1610a63e97d69c2")
        self.assertNotEqual(historical["genesisBlockHash"], release["genesisBlockHash"])
        self.assertEqual(historical["binarySha256"], "0a2b7fdce8ba9036b40e58a05bde46e2b1a7a8799e1ef94fa5f8b3ceb31c6b35")
        self.assertEqual(net["deploy"], "gated")
        self.assertTrue(all(root == {"status": "missing", "verified": False} for root in net["roots"].values()))
        self.assertEqual(release["httpAdmission"]["status"], "pending")
        self.assertEqual(release["roots"], {})
        self.assertEqual(install["status"], "not_installed")
        self.assertEqual(install["apps"], {})
        self.assertEqual(template["status"], "template")
        self.assertEqual(template["approvalReference"], "")
        self.assertEqual(template["approvedBy"], "")
        self.assertEqual(template["approvedAt"], "")
        self.assertEqual(template["apps"], [])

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
