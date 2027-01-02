# Actions cache major bump change record

Change ID: SEC-2027-01-02-ACTIONS-CACHE-V6
Risk class: Routine (CI workflow only): the `public-hosting-real` job switches from `actions/cache@v4` to `actions/cache@v6`
KS invariants: KS-1, KS-2, KS-3, KS-4, KS-5, KS-6, KS-7 unchanged; no application runtime, provider key, wallet secret or session cookie is touched
Assets and trust boundaries: `.github/workflows/ci.yml` and the GitHub Actions npm cache for `~/.npm`, keyed by runner OS and the pinned DSH version; the action runs on the CI runner only
Data flow: the cache step stores and restores public npm downloads under `~/.npm`; no repository secret, credential or user data is passed to the action or stored in the cache
Alternatives considered: keep `actions/cache@v4` (rejected: older major; the other actions already track major tags); pin a commit SHA (rejected: the workflow tracks major tags for all actions)
Rollout flag: none
Evidence: PR CI run for the branch: `rust`, `plugin`, `launcher`, `public-hosting`, `public-hosting-real`, `wallet`, `lean`, `scaffold`, `package` and `docs` all pass
Rollback: revert the workflow line to `actions/cache@v4`; no stored data or configuration to migrate
Residual risk: a third-party action major update changes cache implementation details; the cache holds npm downloads only, and the step may be re-run without it if the cache service is unavailable
Owners and roles: dependency update: dependabot; change sponsor, implementation owner, security reviewer and release approver: pending assignment
Security approval: pending PR review
Release approval: pending merge approval
Review date: 2027-02-01
Expiry: 2027-03-31
