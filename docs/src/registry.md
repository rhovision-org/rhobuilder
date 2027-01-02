# Registry and reuse

<!-- spec:PR-REGISTRY-SCHEMA -->
The registry is the builder’s source of truth for what already exists. It is curated, not
discovered: rholo has no indexer, and a `rho:id` lookup proves resolution, not code
identity.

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

`r-sure.claim` (insurance) and `r-gen.claim` (knowledge) are different. `r-share.cover` is
booking-internal, not general insurance. r-gen identity/credential is the on-chain
primitive; BYOID/FreeTrust are external references.

## Modes

- **reuse** — call the registered primitive through an adapter and resolve its component
  key per arm.
- **extend** — adapter-only, or a new-version proposal to the sibling repo. Never edit
  deployed Rholang.
- **new** — a genuinely uncovered capability, with `whyUnique`, a checked
  `noRegisteredAlternative`, and a recorded user override.
- **network** — a primitive’s per-network root/status; a `candidate` or `missing` root is
  not a verified dependency.

## Pins

- r-cash `49b441d…`, rholo `841cb84…`, node `e2d073d…`, toolchain 1.95.0.
- r-gen is per-consumer: `bcc840c…` in r-print, `c0ae67d…` in r-sure.
<!-- spec:PR-PIN-PLACEHOLDER -->
- r-share/r-print/r-bridge local HEADs are not configured pins; record
  `TBD-review-required` until a maintainer pins them.
- Drift reads `git show <rev>:<path>`, never a dirty worktree, and fails “pin unavailable”
  rather than reporting false drift.

## Networks

- Devnet: shard `/root`.
- Testnet uses the current reviewed chain identity and archived Rholo artifact in
  `registry/networks/testnet.release.json`. It records the December 31 network
  `testnet-b8ff68fc33437e42`, shard `/testnet`, and genesis
  `b8ff68fc33437e42528a340d8e69b13ccc4fc6be25b6bb8848362d7e77e38919` (topology and block zero).
  The previous December 4 release is preserved byte-for-byte under `registry/networks/history/`.
  The builder compares the profile with a read-only observation of the endpoint. The
  release names the D-1 signing scheme and SDK revision; HTTP admission remains `pending`
  and signed writes stay gated. The archived artifact digest is not independent current
  host attestation. See the [baseline evidence](baseline.md).
- Mainnet: no live rhovision rholo mainnet; the profile is read-only, refuses deploys, and
  points at `networks/mainnet.activation.json` for the unmet prerequisites.

## Testnet baseline

The current client release publishes no verified application roots for the reviewed current genesis.
Earlier candidate addresses belong to an earlier chain. See the [public testnet baseline](baseline.md)
for blockers and approval checkpoints.

A verified app entry in `install/<network>.json` carries `commit`, `root`, `steps` and
`evidence` (deploy id, finalized block hash/number, scheme and genesis). Dependency
resolution prefers release roots, then verified install roots. A disagreement is a
`RootConflict`; an entry or manifest bound to another genesis is ignored as
`previous-genesis`. Devnet manifests written before this evidence existed remain usable
locally.

`rhobuilder baseline verify` re-resolves every recorded root and requires finalized
success; a stored manifest is evidence, not authority. A testnet reset invalidates it.

## Read budget

Public `explore-deploy` returns HTTP 429 quickly. Identity probes use
status/capabilities/shards/blocks. Root verification is opt-in, cached and backoff-aware;
a 429 is `not_run`, not a pass.

## Read next

- [Design and reuse](design.md) — the gate that consumes this catalog.
- [Public testnet](baseline.md) — blockers and campaign gates.
- [Command reference](command-reference.md) — `registry list|get|graph|verify|drift`.
