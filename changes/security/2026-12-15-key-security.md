# Key security change record

Change ID: SEC-2026-12-15-key-security
Risk class: Invariant-weakening (tightening; no invariant is relaxed)
KS invariants: KS-1, KS-2, KS-3, KS-4, KS-5, KS-6, KS-7
Assets and trust boundaries: model-provider API keys, deploy-wallet ciphertext/password,
OAuth/session secrets, DSH host process memory, browser form state, public control plane,
per-user systemd units and instance helper.
Data flow: browser form -> authenticated studio host -> DSH credential seam -> provider.
Interactive provider refs are now memory-only; legacy DSH-file provider refs are purged;
no browser storage is used. Wallet passwords continue on stdin only. Public-hosting
request bodies transit the control plane in memory but are never persisted or logged.
Alternatives considered: keep DSH 0600 provider-key file and add an agent sandbox read
fence; adopt browser localStorage credential mode (rejected); direct per-instance TLS
credential origin (deferred follow-up).
Rollout flag: interactive memory-only mode is unconditional for web launches; no flag
restores file-backed provider refs or browser storage.
Evidence: `make spec-check`, `make public-host-ci`, `make ui-test`, `make launcher-test`,
`cargo test -p rhobuilder-chain -p rhobuilder-core`, real DSH/browser smoke, mdBook build.
Rollback: lock/clear provider credentials and revert code only to a version that does not
persist interactive provider keys, does not use browser storage, and keeps the hardened
wallet KDF. No rollback to the legacy plaintext provider-file interactive mode.
Residual risk: OS/root/physical memory and swap are outside the boundary; a browser script
that captures the form before submission can read a key, so trusted-origin/XSS controls
remain mandatory. A real-DSH agent-tool canary test and persistent-backend policy remain
owned follow-ups recorded in `spec/security.json`.
Owners and roles: change sponsor: Patrick Mockridge; security lead/red team: security
review recorded in `docs/src/key-security-audit.md`; specification owner: Patrick
Mockridge; implementation owner: Patrick Mockridge; operations reviewer: pending deploy
review; assurance/release approver: pending PR release approval.
Security approval: pending PR review; implementation author is not the security approver.
Release approval: pending merge approval; implementation author is not the release approver.
Review date: 2027-01-15
Expiry: 2027-03-31
