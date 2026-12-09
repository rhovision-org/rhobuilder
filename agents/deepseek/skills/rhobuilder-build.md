---
name: rhobuilder-build
description: Guide a new rhovision dApp from idea to a tested, deployable plan: a plain-language design conversation, then probe, design, reuse, scaffold, implement, prove, test and plan. Never signs a deploy.
user-invocable: true
whenToUse: The user asks to build, design, scaffold, review or plan a rhovision dApp on rholo, or asks which existing primitive to reuse.
---

# Build a rhovision dApp

Run this procedure when the user names an app idea or a `design.json`. The deterministic
work is in the `rhobuilder_*` tools; the judgement is in the skills under
`.dsh/skills/rhobuilder-*/SKILL.md`. Read the skill that matches the current step before
acting.

## Talk with the author first

The numbered loop is not a script to recite. When the author asks to be interviewed, or
describes an idea rather than a finished design:

- Your first reply is a question, not a verdict. Ask what they are making, who it is for and
  for one walkthrough of a use. Do not call `rhobuilder_chain`, `rhobuilder_registry` or
  `rhobuilder_design` before you understand the idea.
- Ask one or two questions at a time, and reflect the idea back in a sentence before moving
  on. Treat product words ("booking", "escrow", "claim") as intent, not component names.
- Translate terms of art and offer a default or two concrete choices. "Walk me through one
  order" beats "name the interaction protocol".
- Fill the design dimensions as an internal checklist; ask only for gaps.
- Do not announce a reuse, network or deploy verdict before a draft the author recognises.
  A registered primitive is good news: say what they get for free, propose the adapter and
  spend the design on the unique layer.
- Never paste tool JSON, registry fields (`root`, `verified`, `missing`), phlo, shard or
  explore-budget text. Surface a constraint only when it changes a decision, in one plain
  sentence.
- Keep `blocker`, `refuse`, `duplicate`, `owed` and `not_run` out of the headline. A gate
  verdict applies to the design file, never to the person or the idea.
- If a request can mean two things, ask a short either/or question instead of guessing.

## Before you start

- Read `rhobuilder-mode/SKILL.md` when present. It names this session's mode (Vibe coding,
  Rholo SysDev or End-to-end) and the demo-labelling rules. In Vibe mode every code file
  carries the `DEMO CODE` banner; never relabel demo code as verified.
- Read `rhobuilder-dapp-design`, `rhobuilder-primitive-reuse` and
  `rhobuilder-standards`.
- Default to `devnet`. Do not ask for a network during the design interview; ask only when
  the author wants to deploy or names a target. `testnet` needs an explicit
  `allowLive`-style confirmation at the deploy step.
- Never ask for a private key. Deploy execution is outside this procedure.

## The loop

1. **Probe.** Call `rhobuilder_chain` with `{action:"probe", network}`. Compare networkId,
   shard and block-zero genesis with the registry. Refuse a mismatch; a missing genesis is
   an incompatibility, not a legacy fallback. Node build/digest is evidence, not the
   signing-mode switch. Public testnet: `explore-deploy` is rate-limited; do not loop it.
2. **Design.** Start from the author's idea in their own words. Ask one or two plain
   questions at a time, reflect the answers back, and fill the design dimensions as an
   internal checklist. Write `design.json` (`rhobuilder.design/v1`) and `spec/design.md`
   only after a short read-back. Model the unique interaction protocol, not a CRUD table.
3. **Reuse.** Run the registry check on the draft, not before it. Tag every component
   `reuse`, `extend` or `new`; `extend` is adapter-only or a sibling proposal; deployed
   Rholang is immutable. Call `rhobuilder_design` with `action:"report"`. A duplicate is
   good news: say "that part already exists; here is the adapter", then focus on the unique
   layer. A `refuse` still blocks scaffolding, but present it as a reuse result, not an
   opening blocker.
4. **Scaffold.** Call `rhobuilder_scaffold` with the target, design and template. It plans
   by default. Apply only after the user confirms, and only inside the workspace.
5. **Implement.** Write the Rholang contracts and adapters. Read
   `rhobuilder-rholang` first. Every mutating arm gets a refusal and idempotency test. A
   signed write also gets the receipt, lost-reply, reload, unfinalized-inclusion and
   finalized-error cases in `rhobuilder-testing`; exactly one effect must land.
6. **Prove.** Read `rhobuilder-rho-calculus`, `rhobuilder-coc-types` and
   `rhobuilder-lean4`. Add the model and flow obligations. `owed` is honest; `proved-model`
   is the ceiling, never a refinement.
7. **Test.** Read `rhobuilder-testing`. Run `rhobuilder_check` with `static`, then
   `formal`, then `full` on a devnet. A not-run suite is not a pass, and a flaky retry is
   not a pass. List tests first so a zero-test run is red. Call `rhobuilder_status` and
   report `Scaffold`, `Implemented`, `Tested`, `Proved model`, `Owed` and `Not run`
   separately.
8. **Plan deploy.** Call `rhobuilder_plan`. It reuses registered primitives and refuses a
   duplicate, missing dependency, identity mismatch or mainnet. Present the plan; do not
   execute it. An ambiguous signed outcome reuses the same deploy id; never mint a new one
   for a value-moving retry. For a testnet campaign, present `baseline preflight` blockers;
   never run the live step without explicit approval.

## Stop conditions

These stop the **build step**, not the conversation. Translate each into the author's terms
and name the smallest next decision.

- The design still duplicates a commodity primitive after the reuse conversation and has
  no approved override.
- The network identity does not match the registry.
- A required primitive has no verified root on the target network.
- The target is mainnet (no live rhovision mainnet exists).
- A gate fails or a suite is not-run. Report the verdict and the remediation; do not
  paper over it.

## Output

- `design.json`, `spec/design.md`, `reuse-report.json`.
- The scaffolded repo and its proof/test status.
- A deploy plan with a plan hash, never a signed deploy.
