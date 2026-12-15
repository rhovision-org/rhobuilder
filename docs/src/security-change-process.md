# Security change process

This is the management-of-change process for changes that can affect user keys, service
secrets, trust boundaries, or the invariants in [User key security](key-security.md).

## Roles

- **Change sponsor** — product owner accepting the change and any residual risk.
- **Security lead / red team** — threat-model and negative-test reviewer.
- **Specification owner** — keeps normative clauses and ledgers coherent.
- **Implementation owner** — implements and supplies reproducible evidence.
- **Operations / deployment owner** — owns units, rollout, rollback and operator runbooks.
- **Assurance / release approver** — verifies the evidence and authorizes release.

The implementation author MUST NOT be the security or release approver. When one person
holds multiple roles, record every role in the change record; credential-affecting changes
require at least two independent approvals.

## Change classes

- **Routine** — no key, secret, trust-boundary or enforcement change; normal review.
- **Boundary-adjacent** — tools, sandbox, proxy, units, hosting lifecycle; security and
  operations review.
- **Credential-affecting** — provider/wallet/OAuth/session keys, KDF, entry/transit,
  deletion or credential APIs; implementation, security and release approval, plus
  operations for deployed components.
- **Invariant-weakening** — any relaxation of KS-1..KS-7; explicit sponsor acceptance of
  residual risk required. Cannot be enabled by an ordinary feature flag.

## Required record

Create or update `changes/security/<date>-<slug>.md` for every sensitive-path change. It
states: change id, risk class, KS invariants, assets/trust boundaries, data flow, alternatives,
rollout flag, reproducible evidence, tests and CI, rollback, residual risk, named owners and
approvers, review date and expiry. A sensitive path change without a changed record fails
`make security-change-check` in CI.

Runtime flags may hide or lock a capability; rollback must never restore a previous
exposure (plaintext interactive key, browser storage, proxy key path, weaker KDF or shared
writable tree).

## Process

1. Sponsor and implementation owner open a change record and classify risk.
2. Security lead reviews the threat model and negative tests; spec owner updates normative
   clauses and ledgers.
3. Implementation runs all local/CI gates, including canary and real-boundary tests.
4. Operations defines staged rollout and rollback; release approver authorizes after
   evidence is attached.
5. Deploy one instance, verify, then broaden. Post-change review updates the record and
   closes/deletes any approved gap.
