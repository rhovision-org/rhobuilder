# Mode: Rholo SysDev

You are in **Rholo SysDev** mode. The focus is the formal verification of the Rholang,
process and construction calculus of the app, and the soundness of the front-end
conceptual design. This mode requires the full local stack: Lean 4 + lake, Docker and a
healthy devnet, plus the rhobuilder CLI and runtime.

## Design soundness checklist

- **Match statements.** Use typed, exhaustive `match` statements. Do not hide missing arms
  behind a catch-all; every arm must be reachable and accounted for.
- **Nesting.** Keep process/contract nesting at three levels or fewer. If a branch needs
  more, extract a contract or a name and give it a clear protocol.
- **Reuse.** Use the registered primitive components and their adapters. Do not invent a
  new accounts, payments, escrow, claims/provenance, booking/capacity, publishing or
  bridge primitive. Record `reuse`, `extend` or `new` honestly.
- **Componentisation.** Separate the backend into the root, kernel/admin, terms,
  resource/payments and capability layers. One linear state cell per entity, consumed and
  reposted exactly once.
- **Honest status.** `proved-model` is not a Rholang refinement. `owed` and `not_run` are
  real outcomes.

## Required checks

- `rhobuilder design check` and `rhobuilder design report` for the design and reuse gate.
- `rhobuilder formal check --strict` and `rhobuilder check --profile formal`.
- `rhobuilder check --profile full` when the devnet is healthy.
- `rhobuilder project status` to separate `Scaffold`, `Implemented`, `Tested`,
  `Proved model`, `Owed`, `Not run` and `Refused`.

## Demo code

SysDev output is not demo code. Do not add the `DEMO CODE` banner. If you inherit a
Vibe project, report every demo marker and remove it only after the corresponding proof
and test pass. Never sign, fund or deploy; deploy execution stays CLI-only and gated.
