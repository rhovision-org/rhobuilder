# Risk register

This is a working register, not a policy engine. Each entry names the stage where it
matters, the owner, the current mitigation and its status. Update it when a mitigation
lands; do not delete a risk because the documentation sounds confident.

| ID | Risk | Stage | Owner | Mitigation | Status |
|---|---|---|---|---|---|
| R1 | A writer with filesystem access can regenerate provenance, gate or review evidence after editing the subject | MVP/release | maintainer | `verify` recomputes hashes; stage definitions are compiled in; CI re-runs the gates; git diff and human review | open; evidence is not a signature |
| R2 | Stage gates become bureaucracy and block local iteration | concept/demo | maintainer | concept/demo are cheap; MVP is automated; devnet plans warn rather than refuse; waivers are allowed until release | mitigated in S5 |
| R3 | Traceability becomes checkbox mapping | MVP/release | reviewer | refs are authored, never inferred; `trace` checks references, not meaning; release requires per-requirement tests | open; review must read the text |
| R4 | A vacuous theorem earns `proved-model` | MVP | prover | declaration-line parse, `: True`/`by trivial` rejection, predicate linkage, `#print axioms` audit | mitigated in S2 |
| R5 | A registry pin is `TBD`, so strict provenance cannot verify it | release | registry owner | `--strict` reports `incomplete`, never a pass; the pin owner closes it | open; r-share/r-print/r-bridge pins are TBD |
| R6 | Self-review is recorded as independent review | MVP/release | maintainer | actor fields are self-attested; `--strict` requires distinct ids; human review remains the backstop | open by design |
| R7 | Documentation claims drift from the tree | all | maintainer | `docs/claims.toml` holds probe names, not values; zero probes fail; `check_doc_claims.py` runs in CI | mitigated in S6 |
| R8 | A model deletes the demo marker and deploys demo code | demo | maintainer | `deploy plan`/`execute` read the manifest, provenance and design; demo refusal remains exit 5 | mitigated in S2 |
| R9 | A stale review or stage record is treated as current | MVP/release | reviewer | subject hashes make records stale; `review verify` and `stage check` refuse `stale` | mitigated in S4/S5 |
| R10 | Gate output persists a local path or secret | all | maintainer | evidence stores status, exit code and output hash; raw output only with `--include-output` | mitigated in S1 |
| R11 | A signed deploy uses the wrong genesis or replays a cached body from another chain | testnet/mainnet | maintainer | the client pins network/shard/genesis, refuses before signing, and the SDK rejects a cross-domain cache entry; default caches are genesis-segmented | mitigated <!-- spec:PR-CROSS-DOMAIN --> |
| R12 | Mainnet is activated before its prerequisites exist | mainnet | operator | `registry activation` recomputes every prerequisite from files; `registry-check` fails a premature profile flip; the flip is a separate reviewed commit | mitigated |
| R13 | A campaign or root evidence outlives a network reset | testnet/mainnet | operator | campaign identity is exact; previous-genesis manifests are ignored; deep verification requires finalized success | mitigated |
| R14 | A provisional inclusion, dropped response or finalized error is read as success, or retried as safe | testnet/mainnet | maintainer | persist signature+genesis before POST; reuse the deploy id; read the result at the inclusion block; unknown is not safe-to-retry | open; SDK op cache and tests <!-- spec:PR-NO-RETRY --> |
| R15 | A flaky suite or a zero-test job is counted as release evidence | release | maintainer | keep the first trace; record `flaky`; fail CI; list tests before running | open; enforced in testing |
| R16 | A fixture or runtime differs from the release artifact | testnet/mainnet | maintainer | pin SDK/node/fixture digests; run browser tests in the shipping runtime; re-pin after landing | open; see testing |

## Review cadence

- Re-read the register when a stage claim is made.
- A new risk needs an owner and at least one concrete mitigation.
- "Accepted" is a decision, not a synonym for "fixed".
