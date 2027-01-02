# Public testnet

The all-five baseline is code-complete and dry-run green. **No signed public-testnet
deploy or consolidation has been executed.** The one-click testnet faucet
(`wallet fund --address`) is a non-deploy, rate-limited funding request explicitly approved
outside the campaign process; it does not authorize a deploy. Every signed deploy path
remains gated on a separate explicit campaign approval and a funded key. `baseline fund`
remains a campaign operation, not the one-click faucet.

```sh
make baseline-preflight
rhobuilder --json baseline preflight --network testnet
rhobuilder --json baseline plan   --network testnet
rhobuilder --json baseline run    --network testnet --dry-run
rhobuilder --json baseline run    --network testnet --execute --keys <path>   # exit 5 without approval
rhobuilder --json baseline verify --network testnet --deep --keys <path> \
  --allow-live --confirm 'network=testnet,networkId=…,genesis=…'
```

`baseline preflight` is a read-only report over the registry files. It lists pins
(including `TBD-review-required`), candidate/missing roots, faucet arithmetic, the execution
gates and every blocker. It reports; it does not resolve anything. `--strict` exits 1 while
blockers remain. The campaign evidence template is
`docs/src/evidence/testnet-campaign.template.json`; it is not evidence and must not be
filled until an approved campaign actually runs.

## Signed-path status

The D-1 SDK is adopted: `rcash-sdk` is pinned to `a27e3a8…`, signed writes use Rholo's
genesis-bound preimage, the client refuses a missing, malformed or mismatched
network/shard/genesis before signing, and `--legacy-signing` is an explicit devnet-only
opt-in. Root verification now requires a finalized block and records the deploy id, block
hash/number, scheme and genesis. A verified single app can write
`registry/install/testnet.json` with that evidence.

The signed single-app path is **implemented and locally qualifiable, but not run on public
testnet**. The published profile keeps `deploy: gated`; mainnet stays `refused`. A live
write still needs `--allow-live`, the confirmation token, the stage gate, the wallet
boundary and an approved campaign for the exact identity and window.

Public live remains blocked until:

1. **rholo#729 completes.** The patched node must be deployed to public testnet, a smoke
   <!-- spec:PR-FINALITY -->
   deploy must reach finality, and the client manifest must be republished. Until then
   `testnet.release.json.httpAdmission.status` is `pending` and preflight reports a
   blocker.
2. **Application roots are verified at a finalized block.** A root, or a whole manifest,
   bound to a previous genesis is ignored. A release/install disagreement is a
   `RootConflict` and stops the plan.
3. **The pins are resolved.** `r-share`, `r-print` and `r-bridge` remain
   `TBD-review-required`; all-five stays blocked.
4. **An approved campaign exists.** The operator-created
   `registry/campaigns/<network>.json` must be `approved`, name the observed identity, the
   current window, the app scope, resolved pins and a spend bound. The template is not an
   approval.
5. **The signed window is recorded.** The campaign evidence must name the SDK and builder
   commits, node artifact digest, genesis, per-app deploy id, inclusion block, finalized
   success and the wrong-genesis, legacy and unattested-root refusal controls.

The read-only operations remain available and need no key:

- `rhobuilder --json chain probe --network testnet` — read `/api/v1/status`,
  `/api/blocks/0/0`, `/api/v1/capabilities`, `/api/v1/shards` and
  `/api/last-finalized-block`; compare network id, shard, genesis, node build and faucet.
  It loads no key, signs nothing and sends no POST.
- `rhobuilder --json registry verify --network testnet` — the same read-only identity
  comparison plus manifest-claim reporting. It is not a root proof.
- `rhobuilder --json baseline preflight --network testnet [--project <path>] [--probe]` —
  a pins, roots, SDK, admission, campaign, stage, funding and blocker report. It exits 1
  while blockers remain.
- `rhobuilder --json baseline plan --network testnet` and
  `rhobuilder --json baseline run --network testnet --dry-run` — planning and dry-run only;
  the dry-run loads no key, produces no signed bytes and sends no POST.

## Read-only qualification

The December 4 identity was qualified read-only on 2026-12-05 from a clean checkout of this
commit, using the debug CLI. No key was loaded and no signed or unsigned transaction was
sent.

```sh
cargo build -p rhobuilder-cli
./target/debug/rhobuilder --json chain probe --network testnet
./target/debug/rhobuilder --json registry verify --network testnet
```

`chain probe` returned `ok: true` with:

| Field | Observed |
|---|---|
| `networkId` | `testnet-c21611d1de2d748` |
| `shardId` | `/testnet` |
| `genesisBlockHash` | `c21611d1de2d748727489cca89fdaed7e9187f0235e7e10f41bff6ec6b7acdd3` (block zero) |
| `nodeVersion` | `rholo node 0.1.0 (f7517ee122689f29a1448380dd881e30d3b44b5d)` |
| `nodeBuild` | `f7517ee122689f29a1448380dd881e30d3b44b5d` |

The `networkId`, `shardId`, `genesisBlockHash`, `nodeBuild` and `faucet` checks were all
`ok`. At capture the node reported height 35 and finalized height 31; only the identity
fields above are durable.

The archived December 4 client release (`registry/networks/history/testnet-c21611d1.release.json`) records `sourceSha`
`f7517ee122689f29a1448380dd881e30d3b44b5d` and `binarySha256`
`0a2b7fdce8ba9036b40e58a05bde46e2b1a7a8799e1ef94fa5f8b3ceb31c6b35`; its evidence is
[rholo#686](https://github.com/rhovision-org/rholo/issues/686#issuecomment-7401014429).
The probe observes the node build, not the binary digest.

`registry verify` returned `ok: true` with the same identity checks and manifest claims
`candidate: 3`, `missing: 13`; it reports no `verified` testnet root. The three `candidate`
entries are previous-chain catalog entries retained in `registry/primitives.json`; testnet
dependency resolution excludes them, and no signed Root resolve has proved them.

`baseline preflight` reported nine blockers and exited 1, as documented; `baseline plan`
returned `ok` with `execution: gated`; and `baseline run --dry-run` produced the all-five
preview with no key load, signed bytes or POST.

This is a read-only identity qualification, not a deploy or signing record. It does not
satisfy the signed-path checks above.

### December 31 current chain identity (read-only)

The December 4 chain and release above are historical. The current network is
`testnet-b8ff68fc33437e42`, shard `/testnet`, genesis
`b8ff68fc33437e42528a340d8e69b13ccc4fc6be25b6bb8848362d7e77e38919`.
Public topology and block zero agreed at 12:07 UTC on 2026-12-31; four direct
validator status responses at 11:48:59 UTC reported build
`9c108dc299905992e50d0410cd645ef9009185f5`, tip 1464 and finalized 1460.
This is a node self-report, not an independent current host executable attestation.

The current client release record names the archived build artifact from
[Rholo run 51781733163](https://github.com/rhovision-org/rholo/actions/runs/51781733163),
artifact ID 17847661172, ZIP SHA-256
`cf53e922ebfcc6525d76413ba463693a60bdf55d239de1da33488c21f3df7812`,
ELF SHA-256 `2cafbcd5760ef6ffc97051e26d7d5ef4035e22c4b2436630b1610a63e97d69c2`,
and [Jim's December 25 operator record](https://github.com/rhovision-org/rholo/issues/789#issuecomment-8067002965).
The digest identifies the independently verified archived binary; it is not a new
measurement of each running host. See also [the operator issue](https://github.com/rhovision-org/rholo/issues/729).

HTTP admission remains pending in the release record, deployment remains gated,
the install manifest is empty/not installed, every application Root remains
missing/unverified, and both campaign templates remain unapproved. No current
builder chain probe, signed install, funding, Root verification or rollout is claimed.

## What is implemented

- Vendored, pinned terms for r-cash, r-gen, r-share, r-sure and r-print under
  `registry/install/<app>/<commit>/`; no sibling repo is edited.
- A shared `rcash-sdk` executor with a write-ahead op cache, finality wait, root capture and
  signed Root verification.
- `baseline keygen|fund|plan|preflight|run|verify`; `deploy plan|execute`; and a local-only
  `chain call` for the app suites.
- Adopt-before-deploy: a root is skipped only if every required key resolves at a finalized
  block. A partial root stops the campaign; the op cache is preserved.

## Dry-run gates

`--execute` without `--allow-live`, a funded key and the identity/plan confirmation token
exits 5. The token binds `network`, `networkId`, `genesis` and the plan digest. The dry-run
performs no key load, no signing and no POST. See [Security model](security.md).

## Testnet blocker

All five apps require r-cash `component:account-factory`. The client release manifest has
no verified application roots for the December 4 genesis. Verify existing roots and their required
keys at a finalized block before adoption. A partial candidate stops the campaign and requires
manual reconciliation.

The D-1 signing client is adopted, but the public endpoint has not passed the
[#729](https://github.com/rhovision-org/rholo/issues/729) rollout. A signed campaign on the
current chain therefore still needs the public HTTP admission result and a separate approved
execution window.

## Pins and notes

- r-cash source `49b441d` (installed terms) and D-1 SDK `a27e3a8` (signing client);
  r-gen `bcc840c`, r-sure `0da5d04`.
- r-share `7114acb` and r-print `a2d91b3` are local HEADs recorded as
  `TBD-review-required`; live use needs a maintainer pin or explicit approval.
- r-sure’s config names r-gen `c0ae67d`; the baseline uses `bcc840c`. Prove the adapter on
  devnet before a live campaign; never deploy two r-gen roots.
- The faucet is one drip per address (0.3 REV) and rate-limited. `baseline fund --plan` must
  show the arithmetic; a 429 is `not_run`.
- A stored manifest is evidence, not authority. `baseline verify --deep` re-resolves every
  root; on testnet it signs Root reads, so it needs `--allow-live` and the identity
  confirmation token just like execute. A testnet reset invalidates prior roots.

## Why live remains gated

A live deploy auto-proposes a block on this devnet-mode testnet, spends REV/phlo and writes
an externally visible manifest. That is irreversible in practice; Rholang has no undo. The
campaign is a separate approval, not a side effect of `make check`.

## Read next

- [Security model](security.md) — approval tokens and keys.
- [Troubleshooting](troubleshooting.md) — blocker and 429 handling.
- [Evidence](evidence.md) — why the template is not evidence.
