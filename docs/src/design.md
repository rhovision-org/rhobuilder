# Design and reuse

A design is a `design.json` (`rhobuilder.design/v1`) plus the `reuse-report.json` the gate
emits. The design states the unique value, actors, resources, component tags, graph,
conservation, concurrency and acceptance tests. The gate refuses a `new` commodity
primitive before any code is written.

## Start the conversation, not the gate

A design begins with the author's idea in their own words, not with the schema. Ask one or
two plain questions at a time, reflect the answers back, and keep the fields below as an
internal checklist. A registered primitive is good news: it means less code to build and
prove. Run the reuse gate on a draft and explain a duplicate as "this part already exists"
or "here is the adapter", not as an opening blocker. The gate itself is unchanged: a
duplicate protected kind without an approved override still refuses scaffolding.

The studio composer can build and validate the same document in memory and save it for
continuity; see [Studio tour](ui.md). The CLI remains the authority.

## The document

```json
{
  "schema": "rhobuilder.design/v1",
  "app": { "name": "…", "slug": "…", "summary": "…", "networks": ["devnet", "testnet"] },
  "uniqueValue": "…",
  "actors": [{ "id": "guest", "capabilities": ["book"] }],
  "resources": [{ "id": "dispute", "owner": "app", "stateCell": "disputeState",
                  "lifecycle": ["open", "panel", "resolved"] }],
  "components": [
    { "id": "payments", "tag": "reuse", "primitive": "rcash.account-factory" },
    { "id": "cover", "tag": "extend", "primitive": "rsure.policy",
      "adapter": "cover-adapter.rho", "mode": "adapter-only", "whyExtend": "…" },
    { "id": "panel", "tag": "new", "kind": "custom", "whyUnique": "…",
      "noRegisteredAlternative": ["rsure.claim"], "arms": ["select", "verdict"] }
  ],
  "graph": { "vertices": [], "edges": [] },
  "conservation": [{ "path": "booking → account", "assertion": "…" }],
  "concurrency": [{ "risk": "…", "mechanism": "…" }],
  "acceptance": [{ "id": "a1", "given": "…", "when": "…", "then": "…" }]
}
```

Tags:

- `reuse` — call a registered primitive through an adapter.
- `extend` — adapter-only, or a new-version proposal to the sibling repo. Deployed Rholang
  is immutable; this never edits a sibling.
- `new` — a genuinely uncovered capability. It needs `whyUnique`, a non-empty
  `noRegisteredAlternative`, arms, and — if it duplicates a protected kind — an approved
  override with `reason`, `approvedBy`, `approvedAt`, `scope` and, ideally, `evidence`.
  The override's `approvedBy` is self-attested; `design check --strict` refuses an
  override without evidence and the reuse report records a local evidence file's SHA-256.
- A non-`owed` component names a `lean` theorem and at least one `leanPredicates` entry.
  The checker rejects a vacuous theorem (`: True` or `by trivial`) and requires the
  theorem statement to mention a declared predicate. `leanModule` is reviewer context.

Protected kinds: accounts, payments, escrow, insurance-claim, knowledge-claim, provenance,
identity, booking, publication, bridge. The r-sure claim and r-gen claim are different
kinds.

## Traceability

Acceptance criteria may name what they cover. The fields are additive; an old design
without them is valid but reports `incomplete` from `rhobuilder trace`. A signed write's
criteria also cover the unknown outcome — lost reply, reload/resume, finalized failure,
changed chain identity, busy node — because an execution result is not completion.

```json
"acceptance": [{
  "id": "panel-once",
  "given": "an open dispute",
  "when": "a panelist votes twice",
  "then": "the second vote is refused",
  "components": ["panel-selection"],
  "arms": ["panel-selection.recordVerdict"],
  "tests": ["suite:refusal", "suite:idempotency"],
  "waiver": null
}]
```

- `components` covers a reused capability that has no app-level arms.
- `arms` entries are `component.arm`; a bare arm is accepted only when it is unique
  across components. An unknown or ambiguous ref is `broken`, not a warning.
- `tests` name the suites or cases that exercise the requirement.
- A `waiver` needs `reason`, `approvedBy` and `approvedAt`; it records a deliberate gap.

`components[].armSpecs` can attach acceptance ids, a refusal test and an idempotency test
to a specific arm. `rhobuilder trace --strict` is complete only when every requirement and
every declared arm is mapped.

## The gate

```sh
rhobuilder --json design check --path fixtures/designs/booking.json
rhobuilder --json design check --path fixtures/designs/booking.json --strict
rhobuilder --json design check --path fixtures/designs/duplicate-escrow.json  # exits 2
printf '%s' "$(cat design.json)" | rhobuilder --json design validate --stdin
```

`--strict` refuses warnings as well as failures, with exit 1. That includes an override
without evidence and a non-owed component without `leanPredicates`; the default check
reports them but exits 0.

The report names every conflict (`component`, existing `primitive`, remediation) and lists
`owed` components. A core-to-extension graph edge must be `optional`; the core never calls
an app. A reuse target with no verified root on a target network is a warning, not a pass:
the deploy plan refuses it later.

The fixture set is the executable statement of the rule:

- `fixtures/designs/booking.json` — passes; reuses payments and booking, extends cover,
  adds one custom panel selector.
- `fixtures/designs/duplicate-escrow.json` — refused; names r-sure and other escrow owners.
- `fixtures/designs/duplicate-escrow-override.json` — passes with an override warning.

## Flags and exit codes

`design check` refuses with exit 2; a `--stdin` read is bounded to 1 MiB. See
[Command reference](command-reference.md) for the full surface and JSON envelope.

## Read next

- [Registry and reuse](registry.md) — the catalog and pins.
- [Scaffolding](scaffold.md) — what happens after the gate passes.
- [Core concepts](concepts.md) — reuse/extend/new without the schema.
