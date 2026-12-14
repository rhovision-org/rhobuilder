# Evidence

The machine-readable P5 records are:

- [`evidence/p5-devnet.json`](evidence/p5-devnet.json) — the five pinned roots, the
  hand-authored `bookable-service` root, and nine suite results.
- [`evidence/p5-generic-ledger.json`](evidence/p5-generic-ledger.json) — the generic
  `payments-ledger` root, its four generated contracts, and the static/smoke checks.

They contain no keys. The studio renders both records, including suite statuses, with a
raw-JSON disclosure. `evidence/testnet-campaign.template.json` is a template, not a record;
the UI excludes `.template.json` files from the measured-evidence feed. A real campaign
record adds the frontend source SHA and served `index.html` SHA-256 (with `version.json`),
the signing scheme and SDK commit, the node source SHA and binary SHA-256, the HTTP
admission result, per-app deploy id/inclusion block/finalized success, the wrong-genesis,
legacy-signing and unattested-root refusal controls, and the dropped-response recovery with
exactly one install POST. A loopback result is local evidence for the chosen artifacts, not
public-testnet or Pages authorization. A campaign file in `registry/campaigns/` is an
approval scope, not evidence; the evidence record is filled only after the approved window
runs.

Generated projects also carry their own evidence: `provenance.json` records the origin
hashes, and `evidence/checks/<profile>.json` records what each gate run actually did. Both
are project-local; neither is a signed record.

## Reading it

- `baseline` names each app, its pinned commit, root URI, status and step count.
- `app` names the generated app root and status.
- `suites.results` is the same `pass`/`fail`/`not_run` record written to
  `deployments/suite-results.json`.
- `notes` records the r-cash core-profile decision and the zero-duplicate adopt run.
- The generic ledger record also lists `.rhobuilder-contracts.json` and notes that its
  design arms remain `owed`; it has no behavioural suite.

<!-- spec:PR-EVIDENCE-RECORD -->
Evidence is not authority. The live check is `baseline verify --deep`, which re-resolves
every root at a finalized block. See [Testing and gates](testing.md) for status meaning and
[Glossary](glossary.md) for `not_run`/`owed`/`verified`.

## What is deliberately absent

- No signed public-testnet execution record, because no live campaign has been approved.
  The read-only identity qualification for the December 4 network is recorded in
  [Public testnet](baseline.md#read-only-qualification); it is not a deploy or signing
  record.
- No key material.
- No claim of Rholang refinement; per-app Lean obligations remain `owed`.

## Read next

- [Public testnet](baseline.md) — the read-only first-release scope, qualification and why
  there is no signed run yet.
- [Local devnet](devnet.md) — how P5 was measured.
- [Testing and gates](testing.md) — how to reproduce the checks.
