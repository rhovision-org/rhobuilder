# Entry navigation trust-boundary change record

Change ID: SEC-2026-12-15-ENTRY-NAV
Risk class: Boundary-adjacent
KS invariants: KS-7 (no KS-1..KS-6 weakening; entry stays read-only and Host-checked)
Assets and trust boundaries: top-level studio document route, Host/authority fence,
DSH API request trust fence, browser session cookies and provider keys.
Data flow: cross-site browser navigation -> entryHost check with Host intact but
`sec-fetch-site`/`origin` omitted -> branded SPA shell; API requests still pass the full
DSH admission fence with unmodified headers.
Alternatives considered: rejecting all cross-site entry requests (current bug), duplicating
DSH's trusted-host parser in the UI plugin, or skipping the Host check entirely (rejected;
DNS-rebinding exposure).
Rollout flag: none; applies to all environments, and only the GET/HEAD entry document
route ignores API fetch metadata.
Evidence: `node --test agents/deepseek/ui/test/auth-entry-matrix.test.mjs`, `make ui-test`,
`python3 tools/check_state_model.py`, `make spec-check`, and `make security-change-check`.
The regression test is bound in `state/registry.json` under `SM-AUTH-001`; the CI
bubblewrap install step was made resilient to unrelated third-party apt repositories.
Rollback: revert the entry trust helper and its regression test; API routes are unchanged.
Residual risk: cross-site top-level navigation can render the signed-out entry page, but it
cannot mutate state or call API routes; untrusted Hosts still receive the 403 refusal.
Owners and roles: change sponsor: Patrick Mockridge; security lead: entry trust review in
this record; specification owner: Patrick Mockridge; implementation owner: Patrick
Mockridge; operations: unchanged; assurance/release approver: pending PR release approval.
Security approval: pending PR review; implementation author is not the security approver.
Release approval: pending merge approval; implementation author is not the release approver.
Review date: 2027-01-15
Expiry: 2027-03-31
