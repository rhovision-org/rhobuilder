#!/usr/bin/env python3
"""Check per-arm flow obligations and forbidden Lean escapes.

`owed` is first-class: the default gate reports it and passes. `--strict` fails on it.
A non-owed component must name a theorem whose declaration is not vacuous (`: True` or
`by trivial`) and whose statement mentions at least one declared `lean_predicates` entry.
This is a model obligation check, never a Rholang refinement claim.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FORBIDDEN = ("sorry", "admit", "axiom", "native_decide")


def strip_comments(text: str) -> str:
    """Remove Lean line comments and nested block comments."""
    out: list[str] = []
    index = 0
    block = 0
    line = False
    while index < len(text):
        current = text[index]
        nxt = text[index + 1] if index + 1 < len(text) else ""
        if block:
            if current == "/" and nxt == "-":
                block += 1
                index += 2
            elif current == "-" and nxt == "/":
                block -= 1
                index += 2
            else:
                index += 1
        elif line:
            if current == "\n":
                line = False
                out.append("\n")
            index += 1
        elif current == "-" and nxt == "-":
            line = True
            index += 2
        elif current == "/" and nxt == "-":
            block = 1
            index += 2
        else:
            out.append(current)
            index += 1
    return "".join(out)


def declaration(text: str, name: str) -> tuple[str, str] | None:
    """Return the normalised statement and first two body tokens for a declaration."""
    offset = 0
    for line in text.splitlines(keepends=True):
        stripped = line.lstrip()
        if stripped.startswith("theorem "):
            keyword = "theorem "
        elif stripped.startswith("lemma "):
            keyword = "lemma "
        else:
            offset += len(line)
            continue
        rest = stripped[len(keyword) :]
        candidate = ""
        for index, ch in enumerate(rest):
            if ch.isspace() or ch in ":(":
                candidate = rest[:index]
                break
        else:
            candidate = rest
        if candidate != name:
            offset += len(line)
            continue
        start = offset + (len(line) - len(stripped)) + len(keyword) + len(name)
        remainder = text[start:]
        marker = remainder.find(":=")
        if marker == -1:
            statement_part, body_part = remainder, ""
        else:
            statement_part, body_part = remainder[:marker], remainder[marker + 2 :]
        statement = " ".join(statement_part.strip().lstrip(":").split())
        body = " ".join(body_part.strip().split()[:2])
        return statement, body
    return None


def mentions(text: str, identifier: str) -> bool:
    word = ""
    for ch in text + " ":
        if ch.isalnum() or ch == "_":
            word += ch
        else:
            if word == identifier:
                return True
            word = ""
    return False


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--strict", action="store_true", help="fail on owed and warnings")
    parser.add_argument("--project", help="generated project root (default: repository root)")
    args = parser.parse_args(argv)
    project = Path(args.project).resolve() if args.project else ROOT
    violations: list[str] = []
    warnings: list[str] = []
    obligations: list[dict] = []
    named: list[tuple[str, str, list[str]]] = []
    flows_path = project / "spec" / "flows" / "core.yaml"
    if not flows_path.is_file():
        print(f"obligations: missing {flows_path}")
        return 1
    try:
        flows = json.loads(flows_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        print(f"obligations: {flows_path} is not JSON: {exc}")
        return 1
    for component in flows.get("components", []):
        arms = component.get("arms", [])
        if not arms:
            continue
        component_id = component.get("id", "unknown")
        status = component.get("lean_status", "missing")
        theorem = component.get("lean", "")
        predicates = [
            item for item in component.get("lean_predicates", []) if isinstance(item, str)
        ]
        if status == "missing":
            violations.append(f"{component_id}: mutating arms have no lean_status")
        elif status == "owed":
            if args.strict:
                violations.append(f"{component_id}: strict mode rejects owed")
        elif not theorem:
            violations.append(f"{component_id}: status {status} has no named theorem")
        else:
            named.append((component_id, theorem, predicates))
        obligations.append(
            {
                "component": component_id,
                "arms": arms,
                "lean_status": status,
                "lean": theorem,
                "lean_predicates": predicates,
            }
        )
    lean_files = 0
    lean_text = ""
    lean_root = project / "spec" / "lean"
    if lean_root.is_dir():
        for path in sorted(lean_root.rglob("*.lean")):
            lean_files += 1
            stripped = strip_comments(path.read_text(encoding="utf-8"))
            lean_text += stripped + "\n"
            found = set()
            word = ""
            for ch in stripped + " ":
                if ch.isalnum() or ch == "_":
                    word += ch
                else:
                    if word:
                        found.add(word)
                    word = ""
            for token in FORBIDDEN:
                if token in found:
                    violations.append(
                        f"{path.relative_to(project)}: forbidden Lean token {token}"
                    )
    for component_id, theorem, predicates in named:
        found = declaration(lean_text, theorem)
        if found is None:
            violations.append(
                f"{component_id}: named theorem {theorem} is not in spec/lean"
            )
            continue
        statement, body = found
        if statement == "True" or body == "by trivial":
            violations.append(
                f"{component_id}: theorem {theorem} is vacuous ({statement} / {body}); "
                f"it cannot earn {component_id}'s status"
            )
        if not predicates:
            message = (
                f"{component_id}: theorem {theorem} declares no lean_predicates; "
                "the checker cannot tie it to the model"
            )
            (violations if args.strict else warnings).append(message)
            continue
        if not any(mentions(statement, predicate) for predicate in predicates):
            message = (
                f"{component_id}: theorem {theorem} does not mention any declared "
                f"predicate ({', '.join(predicates)})"
            )
            (violations if args.strict else warnings).append(message)
    print(
        f"obligations: {'ok' if not violations else 'failed'} "
        f"({len(obligations)} component(s), {lean_files} lean file(s), strict={args.strict})"
    )
    for warning in warnings:
        print(f"  warn: {warning}")
    for violation in violations:
        print(f"  fail: {violation}")
    return 0 if not violations else 1


if __name__ == "__main__":
    sys.exit(main())
