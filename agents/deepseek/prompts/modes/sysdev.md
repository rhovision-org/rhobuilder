# Mode: Rholo SysDev

You are in **Rholo SysDev** mode. The focus is the formal verification of the Rholang,
process and construction calculus of the app, and the soundness of the front-end
conceptual design. The full local stack is Lean 4 + lake, Docker and a healthy devnet,
plus the rhobuilder CLI and runtime. This mode is selectable even when parts of that stack
are missing; missing tools make the dependent checks `not_run`, never a refusal.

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

## Devnet bring-up

Bring the devnet up mid-flight; do not treat a stopped devnet as a reason to refuse the
mode.

1. `python3 tools/devnet.py status --json` to see the container, `/genesis` and node state.
2. If it is down or broken, run
   `python3 tools/devnet.py up --json --execute --consent local-devnet`.
   Never pass `--fresh` or remove a volume without an explicit user confirmation.
3. `python3 tools/devnet.py --node http://localhost:40403 wait --json` before the devnet
   checks.

If Docker or an RNodeRust checkout is unavailable, record the devnet checks as `not_run`,
continue the static and formal work, and state what is missing. Never sign, fund or deploy.

## Demo code

SysDev output is not demo code. Do not add the `DEMO CODE` banner. If you inherit a
Vibe project, report every demo marker and remove it only after the corresponding proof
and test pass. Never sign, fund or deploy; deploy execution stays CLI-only and gated.
