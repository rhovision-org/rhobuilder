# New brand artwork change record

Change ID: SEC-2026-12-23-BRAND-ARTWORK
Risk class: Routine (static images; no change to authentication, keys, wallets, networks or instance isolation)
KS invariants: KS-1, KS-2, KS-3, KS-4, KS-5, KS-6, KS-7 unchanged
Assets and trust boundaries: SVG files supplied by rhovision, stripped of their XML prolog and DOCTYPE (no external DTD reference) and without scripts, event handlers or external links; one new public static route, `/rhobuilder-ui/rhobuilder-wordmark.svg`, beside the two existing icon routes
Data flow: the studio serves the images from `agents/deepseek/ui/assets`; no user data is read or sent
Alternatives considered: inlining the lettering in the client (rejected: the existing brand assets are served files)
Rollout flag: none
Evidence: `make ui-test`, `make access-intent-check`, `make docs-check`, and a manual Chrome run of the studio in light, dark and collapsed-sidebar views
Rollback: revert the change; no stored data to migrate
Residual risk: browsers may show the previous icon for up to an hour because the files keep their names and are cached
Owners and roles: change sponsor, implementation owner, security reviewer and release approver: pending assignment
Security approval: pending PR review
Release approval: pending merge approval
Review date: 2027-01-23
Expiry: 2027-03-31
