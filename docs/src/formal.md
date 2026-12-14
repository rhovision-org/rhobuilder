# Lean and RhoApp

Generated apps keep a shallow Lean 4.12 model and vendor the shared `RhoApp` library. The
model is deliberately shallow: it does not formalise Rholang syntax, ERTP, phlo or
cryptography, and a `proved-model` result is not a refinement of deployed Rholang.

**Rholo SysDev** is the mode that uses this path. It is selectable without Lean 4.12 + lake,
Docker and a healthy devnet are present. It requires `rhobuilder formal check --strict`
and the `formal` profile, plus the design-soundness checklist: typed/exhaustive `match`,
nesting at three levels or fewer, reuse of registered components and a componentised
backend. The mode does not turn a shallow model into a Rholang refinement; report
`proved-model`, `owed` and `not_run` honestly.

## RhoApp

`formal/lean/RhoApp` is extracted from r-share’s proven `Basic.lean` and
`Linear/{Cell,Protocol,Deploy,Concurrency}.lean` (AGPL-3.0-or-later, commit `7114acba`).
It provides:

- the linear cell store (`peek`, `take`, `put`, `call`, `commit`), `WF`, and the D1/D2/D3
  rejection theorems;
- helper protocols H1, H2a, H2b and P2;
- deploy atomicity: `deploy_atomic_rollback`, `run_failure_no_leak`, `commit_preserves_wf`;
- concurrency: `commit_commute`, `run_disjoint_commute`, `disjoint_cells_linearizable`;
- shared quantities: `Amount`, `Height`, `Bps`, `floorDiv`, `ceilDiv`, `share`, `sumNat`.

<!-- spec:PR-FORMAL-AXIOM -->
Its axiom audit reports only `propext` and `Quot.sound`.

## Vendoring

A generated app contains:

```text
spec/lean/RhoApp.lean
spec/lean/RhoApp/Basic.lean
spec/lean/RhoApp/Linear/{Cell,Protocol,Deploy,Concurrency}.lean
spec/lean/RhoApp/Audit.lean
spec/lean/VENDORED.json
```

`VENDORED.json` records the source, version, source commit (or `working-tree`) and a
deterministic SHA-256 over the vendored paths and bytes. The app’s `make formal-check` runs
`lake build`, `tools/check_vendored.py` and `tools/check_obligations.py`; a tampered file or
a forbidden Lean escape fails.

```sh
rhobuilder --json formal check --project /path/to/app
rhobuilder --json formal check --project /path/to/app --strict
rhobuilder --json formal sync  --project /path/to/app --source /path/to/rhobuilder
```

`check_obligations.py` reads `spec/flows/core.yaml`. Every component with mutating arms must
declare `lean_status`; `owed` is accepted by default and rejected by `--strict`; a non-`owed`
status must name a theorem. The checker parses the actual declaration line (a comment-only
match does not count), rejects a vacuous theorem (`: True` or `by trivial`), and requires
the theorem statement to mention one of the component's `lean_predicates`. A missing
predicate list or mention is a warning by default and a failure under `--strict`.
`sorry`, `admit`, `axiom` and `native_decide` are forbidden.

`check_axioms.py` runs `lake env lean` on the app's `Audit.lean`, parses `#print axioms`,
rejects `sorryAx` and any axiom outside `propext`, `Classical.choice` and `Quot.sound`,
and requires every claimed theorem to be printed. Without `lake` it exits 2 (`not_run`),
never a pass. This checks the model obligation, not a refinement of deployed Rholang.

## Status vocabulary

`proved-model` means proved about the shallow model. `proved-conformance` additionally
needs a theorem, a corpus vector and a suite assertion. `owed` is first-class. Never write
`verified` or a claim of Rholang refinement.

<!-- spec:PR-FORMAL-EXAMPLE -->
The `bookable-service` example carries a shallow dispute model: `voteOnce` proves the second
vote precondition fails, provider exclusion is explicit, and `settleConserves` proves
`settled + refund = amount`. Its `spec/flows/core.yaml` names `voteOnce` as `proved-model`
with `lean_predicates: [CanVote, Conserved]`; the example's `Audit.lean` prints all three
theorems. `make formal-example-check` overlays the example on the scaffold layout, builds it,
runs the strict obligation gate and audits the axiom output. Generic scaffolds keep their
arms `owed`; their scaffold `True` lemmas are never claimed and cannot earn a
`proved-model` status.

The app keeps its own `Basic`, `Invariants`, `Emit`, `Audit` and `Model/*`; `Emit` and
`Audit` are app-specific names and vectors and are not moved into `RhoApp`.

## Read next

- [Glossary](glossary.md) — `owed`, `not_run`, `proved-model`.
- [Testing and gates](testing.md) — how formal fits the test pyramid.
- [Command reference](command-reference.md) — `formal check|sync`.
