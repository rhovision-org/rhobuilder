# Stages and risk gates

A stage is a named set of machine-checkable requirements. <!-- spec:PR-STAGE-DRIFT --> The definitions are compiled
into the binary; `stages.toml` is a readable copy for operators. Editing
the file does not weaken `rhobuilder stage check`.

## Generated apps

| Stage | Requirements | Effect |
|---|---|---|
| **Concept** | `design.valid`, `reuse.pass`, `acceptance.present`, `review.concept.current` | No scaffold required. A concept review records the design/reuse/acceptance judgement. |
| **Demo** | concept + `provenance.verified`, `demo.labeled`, `trace.not_broken` | Demo/vibe output stays deploy-refused. |
| **MVP** | concept + provenance, `trace.complete`, `gates.static.recorded`, `formal.obligations.current`, `tests.recorded`, `review.mvp.current` | Non-demo testnet/mainnet `deploy plan` needs a current MVP (or release) record. Devnet still plans with a warning. |
| **Release** | MVP + `provenance.strict`, `trace.tests.complete`, `gates.full.recorded`, `formal.obligations.strict`, `review.release.current` | A stronger evidence claim, not a live authorization. `--allow-live` and the confirmation token remain the only path. |

`stage check` evaluates the fixed requirement vocabulary through the same design, reuse,
provenance, trace, formal, gate and review modules the other commands use. It writes
`evidence/stage.json` only with `--record`. A missing, `not_run`, `stale` or failing
requirement cannot pass.

```sh
rhobuilder --json stage check --project <dir> --stage mvp --record
rhobuilder --json stage check --project <dir> --stage release --strict --source-root .
rhobuilder --json project status --project <dir>
```

`deploy plan` adds `stage` and `provenanceDigest` to its envelope. On testnet/mainnet a
non-demo project without a current MVP/release record refuses with `StageGate` (exit 5);
on devnet it reports `stage.ok: false` and continues. `deploy execute --plan` compares the
saved plan's `provenanceDigest` when present; a mismatch is `State` (exit 2).

## What a stage does not prove

- It checks references and recorded evidence, not that a test is meaningful.
- Author/reviewer/model fields are self-attested.
- `provenance.strict` re-checks template, gate and primitive origins against a source
  checkout; it does not prove the checkout is the one that produced the project.
- A release stage is not a live-deploy approval and is not a Rholang refinement.
- A live write also needs an approved campaign record for the exact network, shard,
  genesis and window; the stage gate does not supply that approval.

## rhobuilder itself

The repository uses the existing P0–P6 vocabulary:

| Repository stage | Meaning |
|---|---|
| P0–P1 | Concept and scaffold: registry, design and reuse gate. |
| P2 | Demo: generated skeleton, static gates. |
| P3–P4 | MVP: implementation, formal model obligations, recorded tests. |
| P5 | Measured on the local devnet; evidence records in [Evidence](evidence.md). |
| P6 | Release-gated: code-complete, live execution still gated. |

There is no parallel roadmap vocabulary. A change that claims a later stage must point at
the evidence that supports it.

## Read next

- [Testing and gates](testing.md) — profiles and `not_run`.
- [Evidence](evidence.md) — the measured records.
- [Command reference](command-reference.md) — `stage`, `review`, `trace`.
