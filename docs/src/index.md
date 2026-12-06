# rhobuilder

Design the unique part of a rholo dApp, reuse the rest by `rho:id`, and deploy only what is
new. `rhobuilder` is a DeepSeek Harness (DSH) app builder over the existing rhovision
primitive graph: r-cash, r-sure, r-gen, r-share, r-print and r-bridge.

It guides the author through the design and reuse gate, scaffolds the standard skeleton,
runs static/formal/devnet checks, and produces a deploy plan. The deploy wallet is encrypted
locally; the CLI decrypts it and signs under explicit gates.

## Status

This is the canonical status table. Other pages summarize and link here.

| Area | Status |
|---|---|
| Repo + DSH plugin/skills/launcher | implemented; DSH 0.2.2-rc.5 overlays validate; single studio launch, pinned workspace, preloaded providers, stable `~/.dsh` home with legacy detection; no live model session in CI |
| Rhobuilder studio UI | branded shell; provider onboarding and always-available key replacement, quota guidance, actionable readiness, session console, skill packs, planner hierarchy and rebranch; composer with validated `design.json` save; project status, evidence and testnet preflight; connection recovery and explicit browser sign-out; behind the DSH token fence |
| Non-technical fitness | adversarial review committed; composer, devnet lifecycle, prose errors, project status and evidence renderer address the deferred items |
| Registry + network identity probe | implemented; pinned-commit drift clean; devnet roots verified |
| Design gate + scaffolder | design gate and full/headless scaffold implemented; `bookable-service` is hand-authored; other designs get generic contracts and an install manifest; canonical gates are vendored and hash-checked |
| Lean `RhoApp` + obligations | shared RhoApp, hash check and per-arm obligation gate implemented; `bookable-service` has a shallow `proved-model`; generic scaffolds remain `owed` |
| Devnet end-to-end | P5 measured: r-cash core, r-gen, r-share, r-sure and r-print verified; app root verified; nine suites pass |
| First-release testnet scope | read-only identity and planning; the signed single-app path is implemented behind `--allow-live`, the confirmation token, the stage gate and an approved campaign; public live remains blocked on rholo#729 and verified roots |
| Public-testnet baseline | D-1 SDK adopted; finalized-block Root evidence and install manifests implemented; live signed campaign **not run**; the December 4 client release publishes no verified application roots and HTTP admission is `pending` |
| Mainnet | activation gate implemented and machine-readable; the profile stays `unavailable`/`refused` because no live rhovision rholo mainnet exists |
| MCP server | read-only/plan server implemented with both protocol lanes |

P5 evidence is in [Evidence](evidence.md); the signed-path scope, read-only
qualification and P6 blockers are in [Public testnet](baseline.md). Mainnet is refused; the
[activation checklist](mainnet.md) names what is missing.

## Three modes

| Mode | Use it for | Preferred tools |
|---|---|---|
| **Vibe coding** | Front-end/prototype demos with demo Rholang | Node, Python and the rhobuilder runtime |
| **Rholo SysDev** | Formal verification and design soundness | Vibe tools + Lean 4/lake + Docker and a healthy devnet |
| **End-to-end** | The existing all-bases flow | The same full stack as SysDev |

Vibe code is labelled `DEMO CODE`, checked by `make demo-check` and refused by deploy.
All three modes are selectable; SysDev and End-to-end warn when a runtime tool is missing
and report dependent checks as `not_run`. End-to-end never falls back to Vibe. The mode is
per session and the last one is remembered per workspace. See [Modes](modes.md) and the
[User manual](manual.md).

## Choose your path

- **Non-technical author** — [User manual](manual.md), then [Quickstart](start.md) and
  [Studio tour](ui.md).
- **Developer** — [Workflow](workflow.md), [Design and reuse](design.md), then
  [Command reference](command-reference.md).
- **Operator** — [Install](install.md), [Local devnet](devnet.md), then
  [Public testnet](baseline.md).
- **Maintainer** — [Architecture](architecture.md), [Security model](security.md), then
  [Contributing](contributing.md).

## First five minutes

```sh
python3 tools/launch_dsh.py --check --json
cargo build -p rhobuilder-cli
python3 tools/launch_dsh.py
```

Open the printed token URL. On first start the studio asks for a provider and API key with
the endpoint prefilled. The Studio panel chooses the mode, model, permission, agent family
and skills per session; the Rhobuilder dashboard shows readiness, networks, the primitive
graph, the design composer, project status, evidence and testnet blockers. The **Docs**
button opens the manual at `/docs`. Read the setup hints; a `setup` item is not a pass.
Continue with [Quickstart](start.md) and the [Studio contract](studio-spec.md).

## Project facts

- The workspace has `6` crates; the canonical gate set is `6` files.
- The DSH plugin registers `8` tools; the MCP server exposes `14` read-only/plan tools.
- The design fixtures number `4`; the measured P5 devnet record has `9` suites.

These counts are probed by `tools/check_doc_claims.py`; the claims file holds the probe
names, not the measured values.

## Docs map

| Part | Start here | Also |
|---|---|---|
| User manual | [User manual](manual.md) | [Modes](modes.md), [Troubleshooting](troubleshooting.md) |
| Front | [Install](install.md) | [Quickstart](start.md), [Studio tour](ui.md), [Core concepts](concepts.md), [Glossary](glossary.md) |
| Studio | [Studio contract](studio-spec.md) | [Studio tour](ui.md), [DeepSeek Harness](dsh.md) |
| Build loop | [Workflow](workflow.md) | [Design](design.md), [Scaffold](scaffold.md), [Formal](formal.md), [Registry](registry.md), [Testing](testing.md) |
| Operate | [DeepSeek Harness](dsh.md) | [Devnet](devnet.md), [Testnet](baseline.md), [MCP](mcp.md), [Command reference](command-reference.md), [Troubleshooting](troubleshooting.md), [FAQ](faq.md) |
| Understand | [Architecture](architecture.md) | [Security](security.md), [Gates](gates.md), [Evidence](evidence.md) |
| Appendix | [Contributing](contributing.md) | [Fitness review](review/non-technical-fitness.md), [UI adversarial review](review/ui-adversarial-review.md) |

## What it targets

- **Runtime:** DeepSeek Harness 0.2.2-rc.5 on Node 24.9+ (its `engines.node` floor), native
  plugin, skills and presets.
- **Chain:** rholo devnet and `https://testnet.rhobot.net`; the mainnet profile refuses.
- **Primitives:** r-cash, r-sure, r-gen, r-share, r-print, r-bridge and rholo genesis.
- **Formal:** Lean 4 shallow models; `proved-model` is the ceiling, never a refinement.

## Licence

AGPL-3.0-only. DeepSeek Harness is MIT and is not vendored.
