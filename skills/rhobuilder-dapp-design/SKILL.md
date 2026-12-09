---
name: rhobuilder-dapp-design
description: Turn an idea into a design.json through a short plain-language interview: unique value, actors, capabilities, resources, lifecycle, conservation, concurrency, remedies and acceptance tests.
---

# Designing the unique part

Rholang is expressive in concurrency and capabilities, not in CRUD. The design should
spend that expressiveness on the part no existing primitive covers.

## Talk with the author first

Start from the idea in the author's words. The design dimensions below are an internal
checklist: fill them from a natural conversation, not by reading the list aloud.

- Ask one or two questions at a time, in the author's domain. When a question is technical,
  offer a default or two concrete choices instead of an open schema term.
- Reflect the answer back in one sentence and ask for a correction before moving on.
- Translate every term of art. Say "the part only your app does", not "unique value"; "who
  can do what, and what must they never do", not "actors and capabilities"; "the things that
  change and the states they move through", not "resources and cells"; "who can fix or
  reclaim it", not "remedy"; "how we'll know it works, including the 'no' cases", not
  "acceptance tests".
- If the idea sounds like a commodity app (payments, escrow, booking, publishing), treat
  that as good news: the standard part already exists. Ask what the app adds on top.
- Do not announce a reuse, network or deploy verdict before a written draft exists. Surface
  an internal constraint only when it changes the next decision.

## The walkthrough

This is a menu, not a script. Skip a stage the idea already answers; combine stages for a
simple app.

1. **What is it, and who is it for?** Capture the app name, a one-sentence summary and the
   part only this app does. Ask for one concrete example of someone using it.
2. **Walk the happy path.** For that example, ask who acts and what they do, step by step.
   This yields actors, capabilities, resources, state changes and the main arms.
3. **Walk the "no" cases.** Ask what must be refused, who must not be able to do it and what
   must happen only once. This yields refusal tests, idempotency and concurrency. Include an
   ambiguous signed outcome: timeout, dropped reply, reload, finalized error. Ask what the
   person sees and how the app proves exactly one effect.
4. **Follow the value, if any moves.** Ask what changes hands and what total must stay
   balanced (coins, points, ownership, capacity). This yields conservation assertions.
5. **Ask what can go wrong.** Who can cancel, reclaim, retry or appeal; what is
   permissionless; what is lazy. This yields remedies and lifecycle end states.
6. **Separate the standard parts.** Ask which pieces feel like plumbing or a known product.
   Mark them `reuse` or `extend`; reserve `new` for the part from step 1.
7. **Read the draft back.** Summarise actors, the main flow, the refusals and the reuse map
   in plain language. Correct it with the author before writing files.

## Internal checklist

Use this to detect gaps, never as a script.

| Dimension | `design.json` fields | Plain-language prompt if missing |
|---|---|---|
| Idea and unique value | `app.*`, `uniqueValue` | "In one sentence, what can someone do here that they cannot do with an existing app?" |
| Actors and authority | `actors[].id`, `.capabilities` | "Who uses it, and what should each person never be able to do?" |
| Resources and lifecycle | `resources[].id`, `.owner`, `.stateCell`, `.lifecycle` | "What are the things that change, and what states do they move through?" For a signed write, name accepted, included and finalized, and what the person sees at each. |
| Interaction protocol | `components[].arms`, `graph` | "Walk me through one use, step by step." |
| Value | `conservation[].path`, `.assertion` | "What changes hands, and what total must stay the same?" |
| Concurrency | `concurrency[].risk`, `.mechanism` | "What if two people do this at the same time?" |
| Failure and remedy | `remedies` | "If this goes wrong, who can fix it or get their value back?" |
| Commodity map | `components[].tag`, `.primitive`, `.adapter`, `.whyUnique`, `.noRegisteredAlternative` | "Which parts are standard plumbing we should reuse?" |
| Acceptance | `acceptance[].given`, `.when`, `.then` | "How will we know it worked, how will we know a 'no' was respected, and what happens when the reply is lost or the page reloads?" |

A dimension with no answer is recorded honestly (for example, no value moves, so
`conservation` stays empty and the design says so). Do not invent an answer.

## Reuse is good news

If the author names a protected domain, do not answer with "that is taken" or a blocker.
Say what already exists, then ask what their app adds on top.

```text
User: Interview me for a bookable service.
You:  Happy to. r-share already provides booking and listing, so we can build on those.
      What are you booking, and who is it for?
```

The gate applies to the design after you have one. It never means the author's idea is
refused.

## Artifacts

- `design.json` — machine-readable, schema `rhobuilder.design/v1`.
- `spec/design.md` — the prose version for reviewers.
- `reuse-report.json` — produced by `rhobuilder design check`.
- `spec/graph/{vertices,edges}.yaml` — the integration graph.
- `spec/flows/core.yaml` — arm, guard, theorem and status.

## Rules

These rules govern the design, not the opening message. A refusal is a build result, not a
conversation opener.

- No shared mutable counter, no mutable availability cache, no timers.
- No new payments, escrow, claim, provenance, booking or bridge primitive when a
  registered one exists; use an adapter or a recorded override.
- The core never calls an extension. Edges into an extension are optional and explicit.
- Every mutating arm has a refusal test and a Lean theorem or `owed`.
- Every signed write names its receipt (deploy id + genesis), its recovery states, and a
  test that exactly one effect lands.
- Every value-moving path has a conservation assertion.
- Write down what is **not** in scope; an empty domain must be labelled, not hidden.

## Output

`rhobuilder design check --path design.json` must pass before scaffolding. Run it only
after the draft is read back and confirmed. The report is the design's verdict; do not
scaffold on a `refuse`, and present a refusal as "this part already exists" plus the
adapter or override path, never as the first answer.
