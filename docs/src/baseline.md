# Public testnet

The all-five baseline is code-complete and dry-run green. **No signed public-testnet
deploy, faucet spend or consolidation has been executed.** Live execution requires a
separate explicit campaign approval and a funded key.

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

## First-release scope

The first release declares **read-only public-testnet support**. The supported operations
are:

- `rhobuilder --json chain probe --network testnet` — read `/api/v1/status`,
  `/api/blocks/0/0`, `/api/v1/capabilities`, `/api/v1/shards` and
  `/api/last-finalized-block`; compare network id, shard, genesis, node build and faucet.
  It loads no key, signs nothing and sends no POST.
- `rhobuilder --json registry verify --network testnet` — the same read-only identity
  comparison plus manifest-claim reporting. It is not a root proof.
- `rhobuilder --json baseline preflight --network testnet` — a registry-only pins, roots,
  funding and blocker report. It exits 1 while blockers remain.
- `rhobuilder --json baseline plan --network testnet` and
  `rhobuilder --json baseline run --network testnet --dry-run` — planning and dry-run only;
  the dry-run loads no key, produces no signed bytes and sends no POST.

Signed writes are **deferred for the first release**. The pinned r-cash SDK (`49b441d…`)
still signs the historical deploy preimage; D-1 signing is tracked in
[r-cash#12](https://github.com/rhovision-org/r-cash/issues/12). Testnet HTTP admission is
tracked in [rholo#729](https://github.com/rhovision-org/rholo/issues/729). The client
release publishes no verified application roots for the December 4 genesis. The published
profile keeps `deploy: gated`; mainnet stays `refused`. Live signing remains behind
`--allow-live`, the confirmation token, the stage gate and the wallet boundary in
[Security model](security.md). No signed integration owner is named while the signed path
is out of scope.

Live signing stays gated until the
[#26](https://github.com/rhovision-org/rhobuilder/issues/26) checks pass:

1. Adopt a D-1-capable r-cash SDK and validate the reviewed client release pins with the
   CLI from the qualification environment.
2. Verify each required application root and its keys against the current genesis at a
   finalized block. A missing, partial or previous-genesis root keeps that dependency
   unavailable.
3. Complete the Testnet HTTP admission rollout.
4. In an approved window, execute the signed path with a funded disposable wallet and
   record the SDK and builder commits, node artifact digest, genesis, deploy ID, inclusion
   block and finalized success, plus the identity-mismatch and unattested-root refusal
   checks.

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

The pinned client release (`registry/networks/testnet.release.json`) records `sourceSha`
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

The pinned r-cash SDK still signs the historical deploy preimage. Updating the testnet identity
qualifies read-only probes. A signed campaign on the current chain requires D-1 signing support,
HTTP admission support, and a separate approved execution window.

## Pins and notes

- r-cash `49b441d`, r-gen `bcc840c`, r-sure `0da5d04`.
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
