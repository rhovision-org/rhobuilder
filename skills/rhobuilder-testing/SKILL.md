---
name: rhobuilder-testing
description: Design and run the behavioural harness: suites, refusal and idempotency tests, conservation, concurrency, pass/fail/not-run, devnet and testnet preflight.
---

# Behavioural testing

The harness is Python under `harness/`. It installs contracts on a devnet with signed
deploys and drives arms through their real reply shapes. A static gate is not a test.

## Suite shape

```text
harness/
  deploy.py       render and submit terms
  install.py      signed installer; writes deployments/devnet.json
  actors.py       keys, funding, component resolve
  assertions.py   expect_ok / expect_refusal
  preflight.py    node identity, capabilities, manifests
  run_suites.py   runs suites; exit 0 all pass, 1 any fail, 2 any not-run
  unit_*.py       one behaviour per file
  requirements.txt
```

Every suite writes its result to `deployments/suite-results.json`. A suite that cannot
reach a healthy node is `not_run` and exits 2; it never reports pass. `rhobuilder trace`
maps acceptance criteria to arms and tests; `rhobuilder review record` binds the result to
the current subject. A stale review is not a pass.

The access intent is the source of truth for the two auth paths (provider key and deploy
wallet) and the devnet/testnet/mainnet matrix. After changing a studio, host, gateway, CLI
or template transition, run `make access-test`; a claim without a bound `@access` test
fails. `make network-live` is opt-in, read-only and `not_run` exit 2 when a required
network is unavailable; it never funds or deploys.

## What every mutating arm needs

1. A positive path.
2. A refusal path for each guard, with the exact reason.
3. An idempotency or replay check (`opId`/nonce first).
4. A conservation assertion for every value-moving path.
5. A concurrency check where two requests can race; one consumable datum, one winner.
6. A pause/authority check where the arm is gated.
7. For a signed write, a receipt (`deploy id`, signature, genesis, term hash) persisted
   before the POST and reused after a reload.
8. A lost-reply case: timeout, 503 or ambiguous reply keeps the receipt and produces
   exactly one accepted write, not a second one.
9. An included-but-unfinalized case, a finalized-error case, and a changed-genesis refusal
   that stops before signing.

## Signed writes

A signed arm is not tested until the whole ladder is covered.

| State | Required evidence |
|---|---|
| refused | wrong or unknown genesis, or missing shard metadata: zero signed bytes, zero POSTs |
| accepted | deploy id returned; receipt persisted before the POST |
| included | inclusion block hash/number recorded; the result is read at that exact block |
| finalized | finalized success; the saved receipt is cleared |
| finalized error | terminal; phlo is spent; do not retry under a new id |
| unknown | timeout, 503 or ambiguous reply; the receipt is kept; not safe to retry |

- `ProcessedWithSuccess` from a provisional inclusion is not completion.
- Read the execution result whose `blockHash` equals the finalized inclusion block, never a
  later block. Recovered ids or values must match that result.
- Prove safe-to-retry only when the deploy was not carried.
- A storage refusal fails closed; it never signs twice.

Browser and offline cases: reload with the saved receipt; ambiguous response; timeout;
only-503 polling; included-but-unfinalized; finalized error; storage refusal; review
cancellation; changed genesis. Count exactly one install or write POST.

Fault E2E: let the node accept the POST, drop the reply, reload, resume the saved signature,
observe finalized success, verify the recovered URIs against the receipt from the same
inclusion block, and assert one POST. Write `evidence/acceptance.json` with the pins,
deploy/block ids, recovered addresses and POST count. Local evidence is not public-testnet
or Pages authorization.

## Harness rules

- Read the node through the public HTTP API; sign through the pinned client. Do not
  reimplement signing in Python.
- Use `explore-deploy` only for context-free reads. A read that needs block height or the
  deployer is a signed deploy.
- Anchor `validAfterBlockNumber` at the tip; the deploy lifespan is 50 blocks.
- Finality: finalized + processedWithSuccess + a `(true, …)` reply, read at the inclusion
  block. A finalized error is terminal and charged; an unknown outcome is not safe to retry.
- Never retry a value-moving deploy under a new op id unless you have proved the first had
  no effect.
- One key file per campaign; `--allow-live` for testnet; fresh testnet keys, never devnet
  reuse.
- Public testnet `explore-deploy` is rate-limited (HTTP 429). Cache reads, back off, and
  do not use exploratory deploys in a loop.

## Flakes, isolation and teardown

- Diagnose a flake from its trace. Do not add a retry or a longer timeout to make it green.
  If a retry is unavoidable, keep the first attempt's trace, record `flaky`, and fail CI on
  flaky. A test that passes only on retry is not release evidence.
- A shared fixture key carries chain-wide state. Give each scenario a fresh funded identity
  and assert its preconditions (no prior claim, no directory entry). Do not rely on another
  spec's cleanup.
- Before closing a context the test owns, `await ctx.unrouteAll({ behavior: "ignoreErrors" })`,
  then close with `.catch(() => {})`. A `closed()` flag is not a teardown barrier. Suppress
  only known cancellation errors; keep transport errors visible.
- One explore slot is shared by direct node reads and browser routes. Treat an admission
  refusal as busy: short backoff and a plain "node too busy" result. Do not hide it behind a
  test-only queue.

## Runtime and fixture parity

- Run the test in the runtime that ships. Node/Playwright require
  `import ... with { type: "json" }`; `tsc`/Vite accept it without. A typecheck or build is
  not a browser test.
- Prove the runner collected tests (`playwright test --list` or the runner's list mode). A
  job that runs zero tests is not green.
- Pin the fixture to the release candidate: node source/binary digest and SDK rev. A stale
  localnet is not evidence. Re-pin after a squash or landing; a prior head's result never
  transfers to a new head.

## Profiles

- `static`: build, parse, docs, spec, graph, flows. No node.
- `formal`: static + Lean build/audit/vectors.
- `full`: formal + devnet install + all suites.
- `testnet`: preflight and read-only checks by default; deploy is a separate, gated
  operator command.

## Commands

```sh
make venv
make devnet-up
make keys
make install
make unit-all
make spec-check
make formal-check
make testnet-preflight   # read-only
```

## Read

- `RShare/harness/run_suites.py`, `RShare/harness/actors.py`, `RShare/harness/assertions.py`.
- `RPrint/harness/sibling_*_driver.py` for cross-app fixtures.
- The pinned SDK's `tests/signing_domain.rs` for the mock-node signer and its refusal
  controls.
- The app's `AGENTS.md` for the suite and arm rules.
