---
name: rhobuilder-deploy
description: Plan and execute a deploy: signing, shard and valid-after anchoring, finality ladder, manifests, network identity, faucet, key handling and no-retry rules.
---

# Deploying to rholo

Deployment is a state transition with value at risk. Plan first; sign only in the CLI.

## Signing and submission

- Choose the signing mode from node capability, not a build string. Read `/api/v1/shards`
  (and block zero) for the shard genesis: present means D-1 genesis-bound signing; missing
  means stop with a clear incompatibility error before any key use. `--legacy-signing` is
  an explicit devnet-only opt-in.
- Bind the deploy to the trusted networkId/shard/genesis pin. Cross-check the node before
  signing. A missing, malformed or mismatched genesis is a refusal with zero signed bytes
  and zero POSTs.
- Sign `DeployData` with secp256k1 over blake2b256 of the protobuf bytes:
  `term=2`, `timestamp=3`, `phloPrice=7`, `phloLimit=8`, `validAfterBlockNumber=10`,
  `shardId=11`, `attachments=12`.
- Anchor `validAfterBlockNumber` at the tip. The deploy lifespan is 50 blocks.
- Persist `{deploy id, signature, genesis, term hash}` before `POST /api/deploy`; reuse the
  same deploy id after a reload, timeout or 503. Keep the receipt on an ambiguous reply.
  Only finalized success clears it; a finalized error is terminal and charged.
- Poll `GET /api/v1/deploy-status/{sig}`, then `GET /api/is-finalized/{blockHash}`; after
  finalized success read the execution result for that exact inclusion block.
- Ladder: accepted → included → finalized. A provisional inclusion is not success.
  `ProcessedWithSuccess` and finalized are both required, with a `(true, …)` reply.
- An unknown outcome is not safe to retry. Prove the deploy was not carried before using a
  new id.

## Network identity

Probe `/api/v1/status`, `/api/v1/capabilities`, `/api/v1/shards`, `/api/blocks/0/0` and
`/api/last-finalized-block` before any plan. Compare networkId, shard and block-zero genesis
with the registry pin; refuse a mismatch. A missing shard genesis is an incompatibility, not
a reason to fall back to legacy. Record the node build and binary digest as evidence, not as
the signing-mode switch.

Read the committed `registry/networks/testnet.release.json` for current pins. Probe block
zero and compare it with the manifest before planning. The pinned SDK signs `domainV1`; a
signed campaign still needs the HTTP-admission rollout and an approved window.

## Planning rules

- Reuse registered primitives by `rho:id:`. Deploy only the app's new roots/components.
- Refuse a duplicate commodity primitive, a missing dependency, an identity mismatch, a
  mainnet profile, or an unverified root.
- Manifest: `root_uri`, components, install order, profile, network, block/tx. Generated,
  never hand-edited.
- `deploy plan` is read-only and produces a plan hash. `deploy apply` is CLI-only, requires
  `--allow-live`, the plan hash and an explicit confirmation.
- Write the receipt/op cache before submitting; on an ambiguous outcome, reuse the same
  signed deploy/op id. Never create a new op id for a value-moving retry unless you have
  proved the first deploy was not carried.

## Keys

- Keystore under the working directory, mode 600; never print, log or commit the key.
- Testnet keys are fresh; do not reuse a devnet key.
- No key in a DSH/MCP tool argument, output or error.

## Public testnet limits

`explore-deploy` is rate-limited (HTTP 429). Default probes avoid it; root verification is
opt-in, cached and backoff-aware. A 429 is `not_run`, not a pass.

## Mainnet

There is no live rhovision rholo mainnet. The profile exists, is read-only, and refuses
every deploy before reading a key. Do not claim otherwise.

## Read

- `rholo-fixed/docs/src/developer/building-apps.md`.
- `RWallet/r-wallet/src/api/sign.ts` (signer reference).
- Use the pinned `rcash-chain` crate; do not copy its signing or protobuf code.
