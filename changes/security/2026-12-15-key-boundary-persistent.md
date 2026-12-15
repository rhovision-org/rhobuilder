# Key boundary and persistent credential change record

Change ID: SEC-2026-12-15-KS2-KS4
Risk class: Credential-affecting
KS invariants: KS-2, KS-4, KS-7
Assets and trust boundaries: model-provider key in DSH process memory, agent bash/fs
tools, DSH home and /proc, launcher child environment, persistent hosted secret files,
systemd service manager stdin, and security approval records.
Data flow: browser or explicit launch source -> launcher memory -> private one-shot Unix
socket (0700 directory, 0600 socket) -> DSH credential seam memory -> provider request.
Hosted persistent mode opens a root-owned 0600 file in the service manager and pipes it via
StandardInput; the service user/agent never gets a readable path.
Alternatives considered: agent-only file sandbox (rejected; reads were unrestricted),
browser localStorage (rejected), implicit DSH credential-file key store (removed), separate
credential broker (not needed for the selected launch-secret design).
Rollout flag: no flag enables implicit env/.env/credential-file provider keys; hosted
persistent mode requires explicit source, approval record and systemd-stdin validation.
Evidence: `make security-real`, `make spec-check`, `make launcher-test`, `make ui-test`,
`make public-host-ci`, plugin credential guard tests, key-boundary canary and
systemd-stdin validator tests.
Rollback: clear/lock in-memory keys and disable the persistent source; never restore
file-backed interactive provider keys, browser storage or an agent-readable key path.
Residual risk: root/kernel/physical memory access remains outside the boundary; a
malicious same-origin script that captures the entry form can read the key before
submission; a user-approved agent model can still spend the provider quota through the
normal model path.
Owners and roles: change sponsor: Patrick Mockridge; security lead: red-team audit recorded
in docs/src/key-security-audit.md; specification owner: Patrick Mockridge; implementation
owner: Patrick Mockridge; operations: pending deployment review; assurance/release
approver: pending PR release approval.
Security approval: pending PR review; implementation author is not the security approver.
Release approval: pending merge approval; implementation author is not the release approver.
Review date: 2027-01-15
Expiry: 2027-03-31
