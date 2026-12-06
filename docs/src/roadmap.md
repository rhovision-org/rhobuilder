# Roadmap

The rigour programme is six independently shippable slices. Each leaves `main` green and
can stop the programme at its boundary. This is not an epic that sets the whole product
roadmap by default.

| Slice | Outcome | Evidence | Status |
|---|---|---|---|
| S1 | Deterministic `provenance.json`; `provenance verify`; `check --record`; status badges | unit + CLI integration; scaffold byte-identity | implemented |
| S2 | Vacuous-theorem rejection, predicate linkage, `#print axioms` audit, override evidence, demo consistency | `formal check --strict`, generated `make formal-check` | implemented |
| S3 | Acceptance → component/arm → test → theorem traceability; `trace --strict`; populated registers | `trace --strict` on booking; incomplete/broken tests | implemented |
| S4 | Hash-bound review record; staleness; author/reviewer metadata; plugin/MCP read-only access | `review record`/`verify`; stale-after-edit test | implemented |
| S5 | Compiled-in concept/demo/MVP/release stages; `stage check`; non-demo deploy gate | stage pass/incomplete tests; `evidence/stage.json` | implemented |
| S6 | Stage/risk docs; scope intake; doc-claim probes | `check_doc_claims.py`; issue/PR templates | implemented |

## Non-goals

- No new crates or services.
- No cryptographic signing or non-repudiation. Evidence is tamper-evident, not a
  signature.
- No `rhobuilder.design/v2`; the new fields are additive and old designs remain valid.
- No automatic proof of Rholang refinement; `proved-model` is the ceiling.
- No change to the live-deploy gate: `--allow-live` plus the confirmation token remains
  the only path.
- No write access from the plugin or MCP. Review and stage recording stay in the CLI.

## Next

- The D-1 SDK and the single-app signed path are implemented. Remaining before public live:
  complete Testnet HTTP admission
  ([rholo#729](https://github.com/rhovision-org/rholo/issues/729)), verify application roots
  at a finalized block, resolve the TBD pins, then run an approved campaign and record its
  evidence. Until then public live stays gated; see
  [Public testnet](baseline.md#signed-path-status).
- Complete the mainnet activation gate after a live network exists; the checklist and
  refusal are implemented, and the profile flip remains a separate reviewed change. See
  [Mainnet](mainnet.md).
- Close the TBD registry pins so `provenance verify --strict` can reach `verified` for
  every booked primitive.
- Decide whether a release stage should require a distinct reviewer when the actor is a
  model; today it is recorded and warned, not proven.
- Add targeted friction measurements before any zero-friction programme is accepted; see
  the scope rule in `CONTRIBUTING.md`.
