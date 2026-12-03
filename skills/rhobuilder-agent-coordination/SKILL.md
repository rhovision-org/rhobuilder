---
name: rhobuilder-agent-coordination
description: Coordinate a rhobuilder planner, domain leads and specialists: brief shape, task lifecycle, delegation depth, report reading and the stop conditions.
---

# Coordinating a rhobuilder build

The default studio family is a planner, three domain leads (contracts, proof, delivery),
one specialist per catalog skill and a reviewer. The planner owns the answer; a lead owns
one domain; a specialist answers one bounded question; the reviewer checks evidence.

## When to use

Use this skill when you are the planner or a lead, when a task needs more than one skill,
or when a delegated report is ambiguous. Do not use it to justify a team for a one-line
question: a specialist is cheaper than a task graph.

## Roles and depth

| Role | May delegate to | Depth |
|---|---|---|
| Planner | leads, reviewer | 2 |
| Lead | its own specialists | 1 |
| Specialist | nobody | 0 |
| Reviewer | nobody | 0 |

A lead MUST NOT delegate to another lead or to a team. A specialist has no subagent tool.
The planner MUST NOT spawn a second planner. The runtime enforces this with
`allowedAgentPresets` and `maxDepth`; do not try to route around it.

## Task lifecycle

1. Create one task with a subject, a bounded description and `blocked_by` when it depends
   on another task.
2. Send the owner an explicit `send_message`; a task change wakes nobody.
3. Update the task with `expectedRevision`; a stale revision is a retry, not a licence to
   overwrite.
4. Close the task only when its acceptance condition is evidenced.

## Brief shape

A brief is short enough to read in one pass:

```text
Objective: <one sentence>
Files/design: <paths, design.json, spec/flows/core.yaml>
Acceptance: <a named check or given/when/then>
Stop if: <the condition that makes this a refusal or a not_run>
Return: <what the report must contain>
```

Do not ask a specialist to "review everything". Name the contract, arm, flow, gate or
design field. Do not paste a whole transcript; quote the relevant lines.

## Reading a report

- A claim without a file, command, check or measured record is `not_run`.
- `owed` is a real outcome. Do not convert it to pass because the rest looks green.
- A refusal is information: report the gate, the cause and the smallest remedy.
- A shallow Lean theorem is `proved-model`, never a refinement of deployed Rholang.
- A review is `evidence/review.json`, bound to subject hashes. A `stale` record is not a
  pass; actor fields are self-attested.
- A live deploy claim needs the network, the confirm token and the Root evidence.

## Handoff

The planner composes the final answer from the leads' reports and the reviewer's findings.
It states what is implemented, tested, proved-model, owed and not run. It never signs,
funds or executes a deploy.
