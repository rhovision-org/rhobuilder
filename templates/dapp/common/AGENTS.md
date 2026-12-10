# __app_name__ operating notes

Authority order: `contracts/src` and the gates > `spec/` > `docs/` > this file.

## Platform rules

- One linear state cell per entity: take, validate, repost exactly once, reply.
- `select` is not committed choice. Do not use it.
- Deploy term cap 64 KiB inclusive; keep the client term under 56 KiB.
- Peeks are hints, not locks. Never carry a peeked record across an external await.
- Unmatched `for` is silent; match reply shapes exhaustively.
- `*x` sends a name; `@x` sends data. Capabilities are passed by name.
- After value moves, an unexpected branch calls `1/0` so the deploy rolls back.
- No timers. Deadlines are block heights; the block timestamp is the proposer's clock.
- `explore-deploy` has no block context. A read that needs height is a signed deploy.
- Deploy lifespan is 50 blocks. Anchor `validAfterBlockNumber` at the tip.
- Finality = finalized + processedWithSuccess + `(true, …)`, read at the inclusion block.
- A signed write is bound to the shard genesis. Probe it; refuse a missing or mismatched
  genesis before signing.
- Persist the deploy id, signature and genesis before the POST. Reuse the same id after a
  reload; clear only on finalized success. A finalized error is terminal and charged.
- Accepted -> included -> finalized. An unknown outcome is not safe to retry.

## Wallet access (read-only)

- The web client may connect an injected EIP-1193 wallet (MetaMask, Brave) to derive the
  rholo/REV address, read the balance and request test REV. That connection is read-only.
- MetaMask and Brave cannot sign a rholo deploy: rholo needs DER secp256k1 over BLAKE2b-256
  of the D-1 preimage, which EIP-1193 does not expose. Never present an extension account as
  a deployer or call a signing/transaction RPC for a rholo write.
- Signed writes remain CLI-only with the encrypted local wallet; a browser test key is not a
  deploy signer. Mainnet is refused; faucet funds are test-only.

## Reuse

The design's component tags are binding. Reuse a registered primitive by `rho:id:` through
an adapter. `extend` is adapter-only or a new-version proposal; never edit a sibling
repository. A `new` commodity primitive needs an approved override in `design.json`.

## Evidence

`make check` covers spec structure, term budgets, docs and JSON. `make parse-check` is
separate and reports `not_run` without `RHOLO_DIR`. `make formal-check` is Lean. A suite
that cannot reach a healthy devnet is `not_run`, never a pass. `proved-model` is the
ceiling, not a refinement of the deployed Rholang.

- A suite that passes only on retry is `flaky`, not green. List tests before running; zero
  collected is red. Do not add retries or longer timeouts to hide a failure.
- Browser E2E covers reload with the saved receipt, ambiguous response, timeout, finalized
  error, storage refusal and review cancellation; assert exactly one install POST.
- Before release, pin frontend source/index/version, node source/binary and network
  identity. A runner without a required pin exits nonzero and writes nothing.

## Commands

```sh
make check
make parse-check RHOLO_DIR=/path/to/rholo-fixed
make formal-check
make unit-all RHOBUILDER_DEVNET=1
```
