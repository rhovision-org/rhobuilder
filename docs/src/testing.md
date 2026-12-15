# Testing and gates

There is one gate implementation per check. The builder does not reimplement a gate that
the generated project also runs.

<!-- spec:IF-CHECKER-FIXTURES -->
## Test layers

| Layer | Command | What it proves |
|---|---|---|
| Rust | `cargo test --workspace` | core, registry, chain, formal, gates and CLI behavior |
| SDK signing | `make sdk-signing-test` | the pinned SDK's mock-node D-1 domain, cache and refusal tests; zero collected fails |
| D-1 node | `make d1-node-test` | manual disposable-node qualification; `not_run` without `RHOLO_D1_NODE` |
| Plugin | `node --test agents/deepseek/plugin/test/*.test.mjs` | argv mapping, JSON envelopes, renderers and prose errors |
| Studio UI | `make ui-test` | host routes, save containment, slots and vm-rendered components |
| Access intent | `make access-intent-check` | schema, every studio route and CLI command surface, `@access` bindings, rendered page and nonzero counts |
| Specification coverage | `make spec-check` | file classification, claim-to-owner/test/gap bindings, check catalog and generated coverage page |
| Security change control | `make security-change-check` | sensitive-path diffs require a `changes/security/` record with roles, risk, evidence, rollback and residual risk |
| Key boundary (real DSH) | `make security-real` / `key-boundary-smoke` | real pinned DSH memory-only launch key, no canary in files/env/logs/catalog and bash sandbox hides the parent process |
| Public hosting | `make public-host-ci` | OAuth control-plane unit/process/artifact contracts, helper and launcher checks, access intent and doc claims |
| Public hosting (real DSH) | `make public-host-smoke` (`--require` in CI) | two real hosted instances + control plane: launch, cookie exchange, env fields, isolation, scrubbed keys |
| Access suites | `make access-test` | intent + agent rules + fake network matrix + generated template + public-host tests |
| Network (live) | `make network-live` | manual opt-in read-only devnet/testnet probes; `not_run` exit 2 |
| Launcher/tools | `make launcher-test` | overlay, readiness, devnet tool and docs checker |
| Docs | `make docs-check` | mdBook build, SUMMARY coverage, links, anchors and canonical status |
| Scaffold | `make scaffold-e2e` | generated project static gates, cargo check and formal check |
| Formal | `make formal-check` | shared RhoApp builds; exit 2 when `lake` is absent |
| RhoApp axioms | `make rhoapp-axioms` | every declared `#print axioms` theorem is printed with no `sorryAx` or disallowed axiom |
| Formal example | `make formal-example-check` | bookable-service Lean model builds, passes strict obligations and its axiom audit |
| Stage copies | `make stages-check` | both readable `stages.toml` copies match the compiled Rust table |
| Evidence records | `make evidence-check` | committed evidence is marked historical and the docs deny live authority |
| Registry | `make registry-check` | catalog shape and measured network identity |
| Vendoring | `make vendor-install-check` | pinned vendored terms and hashes |
| Gates | `make gates-check` | canonical checkers and vendored copies match |
| Package | `make package-check` | complete release layout and self-test |
| MCP | `make mcp-test` | both protocol lanes and a real bridge call |

`make check` runs the developer/CI set; it does not require a live devnet or Lean.

## Generated project profiles

`rhobuilder check --project <dir> --profile ...` runs the project’s own Makefile targets:

| Profile | Contents |
|---|---|
| `static` | `make check`: spec, graph, flows, docs and `demo-check` |
| `formal` | `make formal-check`: Lean, vendored hash, per-arm obligations |
| `full` | static + formal + `make unit-all` (devnet harness; `not_run` when off) |

`parse-check` is separate because it needs the pinned node parser. `static` does not claim
it ran.

`demo-check` is a project gate (not a canonical `GATES.json` entry). It reads
`.rhobuilder.json`; a project marked `"demo": true` must carry the `DEMO CODE` banner in
every supported code file. It fails with the paths and tells the author to remove the
marker only after SysDev/End-to-end verification. Deploy independently refuses a demo
project with exit 5.

## Not run is a result

A suite or gate can return `not_run` when the node is absent, throttled or degraded, or
when `lake`/Docker is missing. It is never converted to a pass. `make unit-all` and the
generated `run_suites.py` check node health first.

`deployments/suite-results.json` records `pass`, `fail` or `not_run`. The P5 records in
[Evidence](evidence.md) are the measured examples.

## Access model and falsifiable intent

The studio has two independent capability paths: an AI model-provider key (chat and
planning) and an unlocked deploy wallet (balance, faucet and deploy). Full access means both
are available, but neither path blocks the other, and the read-only injected wallet never
counts as a deployer. The executable model is [Access model](access-model.md), generated
from `access/intent.json`.

Every transition, invariant, network claim and agent rule has a stable id and exactly one
bound test, marked by an adjacent `@access:<ID>` tag. `make access-intent-check` compares the
intent with the real host routes, client endpoints, public control-plane routes, plugin/MCP tools and
template exports; an undeclared route or a dangling tag fails. The same checker renders the
docs page, so the page cannot drift by hand, and a zero count fails.

`make access-test` also checks the generated `AGENTS.md` anchors, the plugin/MCP tool
surface, the template signing allowlist and that `run_suites.py` exits 2 without
`RHOBUILDER_DEVNET`. The fake network mode is deterministic and uses no sockets. The live
mode is explicit:

```sh
RHOBUILDER_NETWORK_OPT_IN=1 make network-live
```

It probes the local devnet and public testnet read-only, checks the mainnet profile is
refused with no endpoint, and never writes, funds or deploys. An unreachable, degraded or
rate-limited target is `not_run` exit 2, never a pass.

## What the statuses mean

- **Tested** — recorded suites pass.
- **Not run** — the check did not execute; inspect the reason.
- **Proved model** — a shallow Lean theorem; never call it Rholang `verified`.
- **Owed** — a proof obligation is still missing.

See [Glossary](glossary.md) for the vocabulary and [Command reference](command-reference.md)
for flags and exit codes.

## CI

`.github/workflows/ci.yml` has jobs for Rust, plugin/UI, launcher (including the access
intent, agent-rule and fake-network checks), public-hosting (offline contracts and artifact
validation), public-hosting-real (real two-user DSH smoke), wallet, Lean, scaffold, package
and docs. The packaged public launcher and public-hosting tests run in the package job and
release workflow. A release package is built and self-tested on every run. The docs job runs
`mdbook build`, `tools/check_docs.py --book` and the doc-claim checker; the checker rejects
unlisted pages, broken links, bad anchors, a second status table, a missing mode guide, a
stale access page and a missing built `docs/book`.

## Signed-path tests

Basis: rhogov #143–#145. Three layers prove different things:

- **Workspace unit tests** (`cargo test --workspace`) cover identity comparison: a wrong
  network, shard or block-zero genesis is a hard failure, and a signing identity requires a
  valid 64-hex genesis.
- **Pinned SDK fixture** (`make sdk-signing-test`) runs the mock-node `signing_domain` tests
  from the pinned `rcash-sdk`: a D-1 signature posted for the configured genesis, a
  wrong-genesis refusal with no deploy POST, a legacy signature rejected by a D-1 node, a
  cached body from another genesis refused, and a 429 reported as `not_run`.
  `cargo test --workspace` does not compile dependency test targets, so a workspace-green
  run is not evidence that these ran. The runner lists the tests first and fails when zero
  are collected. `make check` runs the collection check; CI runs the full target.
- **Node qualification** (`make d1-node-test`) is an explicit, manual run against a
  disposable patched node. Without `RHOLO_D1_NODE` it reports `not_run` and exits 2, and it
  is not part of `make check`.

Together these prove the signer and the refusal boundary, not a public network.

## Signed-write acceptance

An execution result is not completion. The ladder is accepted → included → finalized.

| State | Required evidence |
|---|---|
| refused | wrong/unknown genesis or missing shard metadata: no signed bytes, zero POSTs |
| accepted | deploy id returned; receipt persisted before the POST |
| included | inclusion block hash/number; execution result read at that exact block |
| finalized | finalized success; receipt cleared |
| finalized error | terminal; fee spent; no retry under a new id |
| unknown | timeout/503/ambiguous reply; receipt kept; not safe to retry |

- `ProcessedWithSuccess` from a provisional inclusion is not success.
- Prove safe-to-retry only when the deploy was not carried.
- A reload resumes the same deploy id; a storage refusal fails closed, not twice.
- Fault E2E: accept the POST, drop the reply, reload, resume the saved signature, observe
  finalized success, recover the URIs from the same inclusion block, and count exactly one
  install POST.
- Write `evidence/acceptance.json` or the campaign record with pins, deploy/block ids,
  recovered addresses and POST count. Local evidence is not public-testnet or Pages
  authorization.

## Browser, runtime and flakes

- Run the browser suite in the runtime that ships. Node/Playwright require
  `import ... with { type: "json" }`; `tsc`/Vite accept it without. A typecheck is not a
  browser test.
- Prove the runner collected tests (`playwright test --list`); zero tests is not green.
- Diagnose flakes; do not hide them with retries or longer timeouts. If retrying, keep the
  first trace, record `flaky`, and fail CI on flaky.
- Give each scenario a fresh funded identity and assert its preconditions; shared fixture
  keys carry chain-wide state.
- Before closing an owned browser context, `await ctx.unrouteAll({ behavior: "ignoreErrors" })`,
  then close with `.catch(() => {})`. Suppress only known cancellation errors.
- One explore slot is shared by direct and browser reads. Treat a 429 as busy with a short
  backoff and a plain "node too busy" result; do not queue it away in the test.

## Traceability

`rhobuilder trace` reads `design.json` and the generated flow/arm registers. It reports
`complete`, `incomplete` or `broken`; `--strict` refuses anything but `complete`. The
check validates references, not whether a test is meaningful; release evidence also needs
the named tests to be recorded.

## Stage evidence

`rhobuilder stage check --stage mvp --record` writes `evidence/stage.json` only when the
fixed requirements pass. `not_run`, `stale` and missing evidence cannot pass. Non-demo
testnet/mainnet plans require a current MVP or release stage; devnet plans report it.

## Review records

`rhobuilder review record --scope mvp` writes `evidence/review.json`, binding the design,
provenance, trace, formal, recorded gates, tests and findings to the current subject
hashes. `review verify` marks the record `stale` after any edit. A stale record is not a
pass. The plugin and MCP expose only `show`/`verify`; recording stays in the CLI.

## Recorded gate evidence

`rhobuilder check --record` writes `evidence/checks/<profile>.json`. The record binds the
gate statuses to the current `design.json`, `.rhobuilder.json`, `Makefile` and gate-file
hashes. `rhobuilder project status` marks a record `stale` when those hashes change, and
`rhobuilder provenance verify` separately checks the project's origin record.

A record is evidence of what ran; it is not a signature. A writer with filesystem access
can regenerate it. The live authority remains a signed Root resolve
(`baseline verify --deep`) and the finalized chain.

## Evidence is not authority

A stored manifest or suite record is evidence of what ran. The live authority is a signed
Root resolve (`baseline verify --deep`) and the finalized chain. Testnet resets invalidate
prior roots.

`make state-check` validates the state model registry and runs the deferred-controller
lifecycle, launch artifact and wallet secret lease tests. The specification is
[State model](state-model.md); the motivating findings are in
[State audit](state-audit.md).

`make auth-check` runs the [auth process model](auth-process-model.md), its bounded
auth-trace model and the tagged auth projection, proxy, identity-epoch and recovery tests.
The real-hosting CI job additionally runs the real-DSH entry route checks and the headless
browser sign-in check; a mock of `authorizeIndex` is not accepted as evidence for those
clauses.
