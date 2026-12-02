---
name: rhobuilder-primitive-reuse
description: Map a design onto the existing primitive graph, tag every component reuse/extend/new, and present a duplicate as a reuse opportunity before refusing it.
---

# Reuse the graph

## Reuse first, and say it as good news

The rhovision repos are one graph, not six products. Reuse is the default and usually good
news: a registered primitive means less code, less proof and less risk.

Run this gate after the author has described the idea and a draft design exists. Before
that, listen and map; do not announce a conflict. A duplicate is an interview finding, not
a verdict to open with.

When a draft duplicates a protected kind, say what the author gets for free and name the
unique layer:

```text
Good news: booking is already a registered primitive, so we do not need to build it.
Your app's unique part is the panel that decides a dispute. I can wire the existing
booking primitive through a small adapter and spend the design on the panel.
```

If the design still needs a duplicate, explain the gate and the override path once, and
ask for that decision. Do not list registry fields, root status or gate internals unless
the author is choosing a deploy target.

Keep the gate strict: a `new` component in a protected kind still fails without an
approved override. The change is when and how you say it, not whether it passes.

## Protected domains

| Domain | Owner |
|---|---|
| accounts, transfers, tokens, FX, stablecoins | r-cash |
| escrow, insurance, syndicates, policies, payouts | r-sure |
| knowledge claims, KAssets, provenance, identity, credentials | r-gen |
| booking, rental capacity, slot allocation | r-share |
| publishing, editions, commissions | r-print |
| cross-chain bridge/relayer | r-bridge |
| governance, external identity/DID | rgov / BYOID / FreeTrust |

`r-sure.claim` (insurance) and `r-gen.claim` (knowledge) are different primitives.
`r-share.cover` is booking-internal cover, not a replacement for r-sure's open insurance.
r-gen identity/credential is the on-chain primitive; BYOID/FreeTrust are external
references.

## Modes

- **reuse** — call the registered primitive through an adapter (`40_payments.rho`,
  `05_rgen.rho`, `06_rsure.rho`). Resolve the component key per arm.
- **extend** — adapter-only: a local contract wraps a registered primitive; or a
  new-version proposal to the sibling repo. Never edit deployed Rholang.
- **new** — a genuinely uncovered capability. Requires `whyUnique`, a checked
  `noRegisteredAlternative`, and a user-approved override.

An override records:

```json
{"component":"my-escrow","reason":"…","alternativesChecked":["r-sure.policy"],
 "reviewer":"…","date":"2026-11-25","scope":"local-app-only"}
```

## Graph discipline

Every mutating or cross-repo arm names:

- a vertex in `spec/graph/vertices.yaml` (owner, kind, component, state, description);
- an edge in `spec/graph/edges.yaml` (from, to, verb, kind, arms, source, status);
- an arm and a theorem/status in `spec/flows/core.yaml`.

Core-to-extension edges are optional and explicit. The extension never calls back into the
core primitive.

## Registry limits

- The registry is curated; there is no indexer and no enumeration.
- A `rho:id` lookup proves resolution, not code identity. Record
  `verified: lookup|manifest|missing|mismatch`.
- r-share and r-print have no authoritative consumer pin in their `configs/`; do not treat
  a local HEAD as a pin. Mark them `TBD-review-required` until a maintainer records one.
- Public testnet `explore-deploy` is rate-limited; verify roots opt-in and cached.
- Root and network status are design-time details. Mention them only when the author is
  choosing a deploy target, and translate them: "this building block is not verified on
  testnet yet" rather than `testnet.root: null`.

## Command

```sh
rhobuilder registry list --network testnet --json
rhobuilder design check --path design.json --json
```
