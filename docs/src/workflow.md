# Workflow

`/rhobuilder-build <idea or design.json>` runs this loop. The CLI equivalent is the sequence
`design check`, `new`, `deploy plan`, then `deploy execute` in the app directory.

1. **Probe.** Resolve the network, compare networkId, shard, genesis block hash and node
   build with the registry, and confirm registry freshness. Public testnet uses
   status/capabilities/shards/blocks, never an exploratory loop. See [Registry](registry.md).
2. **Design.** Start from the idea in the author's words. Ask one or two plain questions at
   a time, reflect the answers back, and fill the design dimensions as an internal
   checklist: unique value, actors, capabilities, resources, lifecycle, value paths,
   failure/remedy and acceptance. Write `design.json` (`rhobuilder.design/v1`) and
   `spec/design.md` after a short read-back. The dashboard composer can build, validate and
   save the same document; model the unique interaction protocol, not a CRUD table. See
   [Design and reuse](design.md).
3. **Reuse.** Query the registry and graph against the draft. Tag every component `reuse`,
   `extend` or `new`. `extend` is adapter-only or a sibling proposal; deployed Rholang is
   immutable. Present a duplicate as a reuse opportunity ("that part already exists; here is
   the adapter") before any refusal. A duplicate commodity primitive without an approved
   override still blocks scaffolding.
4. **Scaffold.** `rhobuilder new --design design.json --template full|headless`. The target
   becomes a DSH project root with its own `.dsh/skills` and launcher overlay. Plan first;
   apply only after the user confirms. See [Scaffolding](scaffold.md).
5. **Implement.** Rholang contracts and adapters. Every mutating arm needs a refusal and
   idempotency test; every value path needs conservation. A signed write also needs the
   receipt, lost-reply, reload, unfinalized-inclusion and finalized-error cases in
   [Testing and gates](testing.md#signed-write-acceptance).
6. **Prove.** Lean model and flow obligations. `owed` is first-class; `proved-model` is the
   ceiling, never a refinement. See [Lean and RhoApp](formal.md).
7. **Test.** Static gates, parser check when the pinned node is present, docs, formal, then
   devnet install and behavioural suites. A not-run suite is not a pass, and a flaky retry
   is not a pass. Browser tests run in the shipping runtime. Record what ran with
   `check --record`; map requirements with `rhobuilder trace`. See
   [Testing and gates](testing.md#browser-runtime-and-flakes).
8. **Review and stage.** A reviewer records `rhobuilder review record --scope mvp` against
   the current evidence, then `rhobuilder stage check --stage mvp --record` records the
   gate. Editing any subject makes the review `stale`; a stale review or stage is not a
   pass. Author/reviewer fields are self-attested. See
   [Stages and risk gates](stages.md).
9. **Plan deploy.** Reuse registered primitives, deploy only new contracts, and refuse a
   duplicate, missing dependency, identity mismatch or mainnet. `rhobuilder deploy plan` is
   read-only.
10. **Execute (CLI only).** Signed deploy with the finality ladder and a manifest. Testnet
    requires `--allow-live` and a confirmation token. See [Security model](security.md).
11. **Close.** Audit registers, docs/status labels, manifests and next steps. Report
    `Scaffold`, `Implemented`, `Tested`, `Proved model`, `Owed` and `Not run` separately; do
    not collapse them into “done”.

## Where each step lives

| Step | Detail page |
|---|---|
| Probe / registry | [Registry and reuse](registry.md) |
| Design | [Design and reuse](design.md) |
| Scaffold | [Scaffolding and project status](scaffold.md) |
| Prove | [Lean and RhoApp](formal.md) |
| Test | [Testing and gates](testing.md) |
| Execute | [Public testnet](baseline.md), [Security model](security.md) |
| Commands | [Command reference](command-reference.md) |
