#!/usr/bin/env python3
"""Validate an operator-provisioned systemd-stdin persistent provider-key backend.

The manager opens a root-owned 0600 secret and pipes it to the launcher's stdin, which
consumes it into the one-shot DSH memory channel. This check proves the deployed files
carry no secret in the non-secret env file, have the required mode/owner and approval record.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APPROVAL_FIELDS = (
    "Change ID",
    "Risk class",
    "KS invariants",
    "Rollout flag",
    "Evidence",
    "Rollback",
    "Residual risk",
    "Owners and roles",
    "Security approval",
    "Release approval",
    "Review date",
    "Expiry",
)


def check(
    *,
    secret_file: Path,
    env_file: Path,
    drop_in: Path,
    approval_record: Path,
    owner_uid: int = 0,
) -> list[str]:
    errors: list[str] = []
    if secret_file.is_symlink() or not secret_file.is_file():
        return [f"secret file must be a regular non-symlink file: {secret_file}"]
    info = secret_file.stat()
    if info.st_mode & 0o077:
        errors.append(f"secret file {secret_file} must be mode 0600/0400")
    if info.st_uid != owner_uid:
        errors.append(f"secret file {secret_file} must be owned by uid {owner_uid}")
    try:
        secret = secret_file.read_text(encoding="utf-8").strip()
    except OSError as exc:
        return [f"cannot read secret file: {exc}"]
    if not secret:
        errors.append("secret file is empty")
    if len(secret) > 65_536:
        errors.append("secret file is too large")

    env_path = env_file
    if not env_path.is_file():
        errors.append(f"instance env file is missing: {env_path}")
    else:
        env_text = env_path.read_text(encoding="utf-8", errors="replace")
        if "RHOBUILDER_PROVIDER_KEY_SOURCE=stdin" not in env_text:
            errors.append("instance env must set RHOBUILDER_PROVIDER_KEY_SOURCE=stdin")
        if f"RHOBUILDER_PROVIDER_KEY_APPROVAL={approval_record}" not in env_text:
            errors.append("instance env must name the provider-key approval record")
        if secret and secret in env_text:
            errors.append("instance env contains the provider key value")

    if not drop_in.is_file():
        errors.append(f"systemd drop-in is missing: {drop_in}")
    else:
        text = drop_in.read_text(encoding="utf-8", errors="replace")
        if "[Service]" not in text:
            errors.append("systemd drop-in needs a [Service] section")
        if f"StandardInput=file:{secret_file}" not in text:
            errors.append("systemd drop-in must set StandardInput=file:<secret-file>")

    if not approval_record.is_file():
        errors.append(f"approval record is missing: {approval_record}")
    else:
        record = approval_record.read_text(encoding="utf-8", errors="replace")
        for field in APPROVAL_FIELDS:
            if f"{field}:" not in record:
                errors.append(f"approval record missing {field}")
        if "Credential-affecting" not in record and "Invariant-weakening" not in record:
            errors.append("approval record needs a credential-affecting risk class")
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--secret-file", required=True)
    parser.add_argument("--env-file", required=True)
    parser.add_argument("--drop-in", required=True)
    parser.add_argument("--approval-record", required=True)
    parser.add_argument("--owner-uid", type=int, default=0)
    args = parser.parse_args(argv)
    errors = check(
        secret_file=Path(args.secret_file),
        env_file=Path(args.env_file),
        drop_in=Path(args.drop_in),
        approval_record=Path(args.approval_record),
        owner_uid=args.owner_uid,
    )
    if errors:
        print("provider-credential-check: failed", file=sys.stderr)
        for error in errors:
            print(f"  - {error}", file=sys.stderr)
        return 1
    print("provider-credential-check: ok (systemd-stdin backend policy and permissions)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
