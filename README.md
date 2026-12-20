# rhobuilder

[![CI](https://github.com/rhovision-org/rhobuilder/actions/workflows/ci.yml/badge.svg)](https://github.com/rhovision-org/rhobuilder/actions/workflows/ci.yml)
[![Licence: AGPL-3.0-only](https://img.shields.io/badge/licence-AGPL--3.0--only-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.1.0-blue.svg)](CHANGELOG.md)

Design the unique part of a rholo dApp, reuse the rest by `rho:id`, and deploy only what is
new.

`rhobuilder` is a DeepSeek Harness (DSH) app builder for rhovision dApps on the rholo
blockchain. It makes the existing primitive graph the default: r-cash for accounts and
payments, r-sure for escrow and insurance, r-gen for claims and provenance, r-share for
booking capacity, r-print for publishing, and r-bridge for cross-chain work.

## What it is

Most dApps should not rebuild accounts, payments or escrow. `rhobuilder` starts from the
opposite assumption: those capabilities already exist on-chain. The author writes only the
coordination, policy or state machine that is genuinely new, and the builder refuses a
`new` component that duplicates a protected commodity primitive.

The result is a design, a generated project skeleton, static/formal/devnet checks and a
deploy plan that touches only the new contracts. Signing remains a separate, explicit CLI
action.

```text
idea
  └─► design.json ──► reuse gate (registry + graph)
                       └─► scaffold ──► static / Lean / devnet suites
                                          └─► deploy plan ──► gated signed execute
```

The stack is deliberately thin:

```text
DSH studio / native plugin / MCP server
                 │
                 ▼
        rhobuilder CLI (JSON envelopes, decisions, gates)
                 │
    registry · templates · gates · formal · fixtures
                 │
                 ▼
        rholo devnet / gated public testnet
```

Read [Core concepts](docs/src/concepts.md) for the mental model and
[Architecture](docs/src/architecture.md) for the component map.

## Part of the RhoVision collective intelligence

RhoVision's vision is collective intelligence: autonomous people, and the bots that speak for them,
thinking and deciding together with no central server, so that a group is smarter than any one of its
members. **Autonomy is the key.** You own your identity, your story, your room and your vote; the
collective is what forms between members who stay themselves. **Trust is built, not assumed:** members vouch for each other, and those ratings form trust networks that weigh what each one says. **There is anonymity in numbers:** groups are people, and what a group shares outward is counts, statistics and results, protecting each member's privacy; anonymous voting within groups is planned for QuantumOS and for public or private chains. EIES research found four things a collective intelligence needs: **privacy, anonymity, autonomy and messaging**. Success follows Einstein's formula, A = x + y + z: work hard (easily), play hard, and keep your mouth shut. Whatever we say in public is a commitment open to criticism, so we speak freely in groups we trust. Personal goals and habits stay private ([success frameworks](https://github.com/rhovision-org/quantum-os/blob/main/docs/success-frameworks.md)). Joining it takes five moves:
**make your bot**, **open your room**, **invite people**, **form groups**, and **query your groups**.
[MyBot.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/MyBot.md#the-path-into-the-collective) walks through all five, starting with the bot.

**Where rhobuilder fits:** when a group needs its own app, it should write only what is new to it. rhobuilder designs that part and reuses the accounts, payments, escrow and provenance the collective already shares on rholo.

| Repository | Live | Its part in the collective |
|---|---|---|
| [quantum-os](https://github.com/rhovision-org/quantum-os) | [rhovision-org.github.io/quantum-os](https://rhovision-org.github.io/quantum-os/) | **Your room.** Peer-to-peer rooms where you invite people, form groups, poll and decide, with AI agents as members. Your bot runs here |
| [quantum-logical-framework](https://github.com/rhovision-org/quantum-logical-framework) | [rhovision-org.github.io/quantum-logical-framework](https://rhovision-org.github.io/quantum-logical-framework/) | **The logic underneath**, machine-checked in Lean. Home of [MyBot.md](https://github.com/rhovision-org/quantum-logical-framework/blob/main/MyBot.md), the guide to making your bot |
| [rhogov](https://github.com/rhovision-org/rhogov) | [rhovision-org.github.io/rhogov](https://rhovision-org.github.io/rhogov/) | **Groups that outlast a room**: membership, liquid democracy, trust and councils on chain |
| [rholo](https://github.com/rhovision-org/rholo) | [rholo.org](https://rholo.org) | **The record**: the chain node that keeps what a group decides when it has to last. Opt-in; rooms work without it |
| [BYOID](https://github.com/rhovision-org/BYOID) | [rhovision-org.github.io/BYOID](https://rhovision-org.github.io/BYOID/) | **Your identity**, owned by you and carried into every room, group and app |
| **rhobuilder** (this repository) | [rhovision-org.github.io/rhobuilder](https://rhovision-org.github.io/rhobuilder/) | **Your group's apps**: design the new part of a rholo app and reuse what already exists |
| [rhobuilder-studio](https://github.com/rhovision-org/rhobuilder-studio) | [rhovision-org.github.io/rhobuilder-studio](https://rhovision-org.github.io/rhobuilder-studio/) | **See an app design** and its races before anything is deployed, with no wallet |
| [r-gen](https://github.com/rhovision-org/r-gen) | [rhovision-org.github.io/r-gen](https://rhovision-org.github.io/r-gen/) | **Work a community judges together**: claims, validations and provenance (CoEngineers and Ingenesist) |
| [rhovision-org.github.io](https://github.com/rhovision-org/rhovision-org.github.io) | [rhovision-org.github.io](https://rhovision-org.github.io/) | **Rholang documentation**, the language the collective's contracts are written in |
| [jimscarver.github.io](https://github.com/jimscarver/jimscarver.github.io) | [jimscarver.com](https://jimscarver.com/) | **Jim's site.** Talk to Jimbot, the first bot, at [jimscarver.com/talk](https://jimscarver.com/talk/) |

## Three modes

The studio asks which kind of work you are doing. Mode is a per-session choice, not a
launcher lock-in.

| Mode | Use it for | Warnings when absent | Demo labels |
|---|---|---|---|
| **Vibe coding** | A front-end or prototype demo with demo Rholang | Node, Python and the rhobuilder runtime | Yes — every code file says `DEMO CODE`; deploy is refused |
| **Rholo SysDev** | Formal verification and design soundness | Lean 4, lake, Docker and a healthy devnet | No |
| **End-to-end** | The existing all-bases flow | Lean 4, lake, Docker and a healthy devnet | No |

All three modes are always selectable. A missing tool is loud and names the install or
bring-up command; its dependent checks report `not_run`, and End-to-end/SysDev can bring
the local devnet up during the session. Nothing is silently downgraded to Vibe. The
sidebar, Studio mode cards and readiness all show the same selected mode; see
[Modes](docs/src/modes.md) for the bring-up commands and the SysDev checklist.

## What is real today

- **P5 is measured on devnet.** Five primitive roots and a generated `bookable-service`
  app root were installed and verified; nine behavioural suites pass. See
  [Evidence](docs/src/evidence.md).
- **The studio is usable now.** One launch opens the studio; three always-selectable work
  modes, provider onboarding, always-available key replacement, session controls, skill packs,
  the planner hierarchy, actionable readiness and provider quota/billing guidance are
  implemented. The mdBook manual is served at `/docs`. Live model turns are not part of CI.
- **The public-testnet signed path is implemented but live-gated.** The D-1 signer,
  finalized-root evidence, single-app executor, campaign gate and mainnet activation
  checklist exist. No signed testnet deploy, faucet spend or consolidation has run.
- **The shared testnet blocker is real.** rholo#729 is open, the December 4 client release
  publishes no verified application roots (including r-cash `component:account-factory`),
  HTTP admission is `pending`, and r-share/r-print pins are `TBD-review-required`. See
  [Public testnet](docs/src/baseline.md#signed-path-status).
- **`owed` and `not_run` are outcomes, not failures to hide.** A shallow Lean theorem is
  `proved-model`, never a Rholang refinement. A check that did not run is not a pass.
- **Mainnet is refused.** There is no live rhovision mainnet; every mainnet path names the
  unmet prerequisites and refuses before HTTP. See [Mainnet](docs/src/mainnet.md).

The canonical status table lives in [docs/src/index.md](docs/src/index.md#status). This
README intentionally does not duplicate it.

## Choose your path

| You are… | Start with |
|---|---|
| A non-technical author | [Quickstart](docs/src/start.md) → [Studio tour](docs/src/ui.md) → [Core concepts](docs/src/concepts.md) |
| A developer | [Workflow](docs/src/workflow.md) → [Design and reuse](docs/src/design.md) → [Command reference](docs/src/command-reference.md) |
| An operator | [Install](docs/src/install.md) → [Hosting on a server](docs/src/hosting.md) → [Public multi-user hosting](docs/src/public-hosting.md) → [Local devnet](docs/src/devnet.md) → [Public testnet](docs/src/baseline.md) |
| An evaluator or maintainer | [Architecture](docs/src/architecture.md) → [Security model](docs/src/security.md) → [Testing and gates](docs/src/testing.md) |

## Prerequisites

| Need | Version / notes |
|---|---|
| Node | 24.9.0+ for DSH 0.2.2-rc.5 (the package declares `engines.node >=24.9.0`). DSH 0.2.3-alpha.2 declares `^24.22.3` or `>=26.13.1`. Older Node may start DSH but is unsupported. |
| Rust | 1.95.0; pinned in `rust-toolchain.toml`. |
| Python | 3.11+ for the launcher (`tomllib`), devnet tool, checkers and packager. |
| Docker | Required for Rholo SysDev and End-to-end; not for Vibe. |
| Lean / `lake` | Used by Rholo SysDev and End-to-end; a missing tool produces warnings and `not_run` checks, not a mode lock. |
| mdBook | Only to rebuild the manual; release tarballs ship the built book at `/docs`. |
| git + network | The first source build fetches the pinned `rcash-sdk` dependency. |

## Quickstart

The first command is a readiness check, not a build. It is read-only and tells you what is
missing before you spend time on the rest.

```sh
git clone https://github.com/rhovision-org/rhobuilder
cd rhobuilder

./launch-local.sh --check --json
```

`setupRequired` is honest. The default check selects End-to-end; a machine without Lean,
Docker or a devnet still reports `ok` with `degraded:true`, per-mode `warnings`, and a
`not_run` effect for the checks that cannot run. Only a broken core runtime (Node, DSH,
rhobuilder, plugin, UI, skills, registry, templates, Python) leaves `setupRequired` and
exits 2. A missing provider key is a `warn` for the studio (the setup dialog will ask) and
`setup` only for a headless run. Install and devnet bring-up hints are in the response and
in [Troubleshooting](docs/src/troubleshooting.md). A `setup` item is not a pass.

```sh
cargo build -p rhobuilder-cli
./target/debug/rhobuilder version --json
```

```json
{
  "ok": true,
  "product": "rhobuilder",
  "schema": "rhobuilder.version/v1",
  "version": "0.1.0"
}
```

Launch the studio:

```sh
./launch-local.sh
```

Open the printed token URL. On first start the studio asks for a provider and API key with
the endpoint prefilled. The **Studio** panel selects the mode, model, permission, agent
family and skill pack per session and during the session; **Rhobuilder** has readiness,
networks, primitives, examples and the design composer. A sidebar footer button and More
menu rows surface readiness, mode, networks and docs without leaving the conversation, and
a wide-sidebar chip above New Session shows the effective mode. The **Docs** button opens
the manual at `/docs` in a new tab. Replace a key later from **Studio → Providers**; a
`Request quota exhausted` notice is the provider account limit, not a rhobuilder limit.
Keys and sessions live in `~/.dsh` by default (`--dsh-home`/`DSH_HOME` override), so they
survive upgrades. The normative contract is [Studio contract](docs/src/studio-spec.md).

Validate the worked example and plan a scaffold without writing:

```sh
./target/debug/rhobuilder --json design check --path fixtures/designs/booking.json
./target/debug/rhobuilder --json new /tmp/rb-app \
  --design fixtures/designs/booking.json --template headless --plan
```

After an explicit apply, read-only project status separates the claims:

```sh
./target/debug/rhobuilder new /tmp/rb-app \
  --design fixtures/designs/booking.json --template headless --apply --force
./target/debug/rhobuilder --json project status --project /tmp/rb-app
```

The report uses `Scaffold`, `Implemented`, `Tested`, `Proved model`, `Owed`, `Not run` and
`Refused`; it never turns a missing run into a pass.

Check the local devnet and the gated testnet without changing either:

```sh
python3 tools/devnet.py status --json
./target/debug/rhobuilder --json baseline preflight --network testnet
```

An unhealthy devnet returns `healthy:false` with a `nextCommand`; it is not treated as a
pass. The testnet preflight reports the current blockers, including the missing verified
roots and the TBD pins. That is the real state.

The full author path is in [Quickstart](docs/src/start.md); the full command surface is in
[Command reference](docs/src/command-reference.md).

## Install from a release tarball

If you do not want a source build:

```sh
cargo build --release -p rhobuilder-cli
python3 tools/package_release.py --check --build --self-test --json
```

The artifact is `dist/rhobuilder-<version>-linux-<arch>.tar.gz` plus `.sha256`. It contains
the binary, `launch-local.sh`, `deploy-public.sh`, registry, templates, formal library,
DSH plugin/UI, skills, tools, MCP server, gates, fixtures and docs.

```sh
cd dist
sha256sum -c rhobuilder-0.1.0-linux-x86_64.tar.gz.sha256
tar xzf rhobuilder-0.1.0-linux-x86_64.tar.gz
cd rhobuilder-0.1.0-linux-x86_64
./bin/rhobuilder version --json
./launch-local.sh --check --json
```

`./launch-local.sh` is the local studio command in both a source checkout and a package;
the old packaged `launch-rhobuilder.sh` name is a compatibility alias. A public server is
deployed with `sudo ./deploy-public.sh` from `/opt/rhobuilder`; it is not a local launcher.
See [Install](docs/src/install.md) for environment variables, upgrade and uninstall.

## Command overview

The CLI is the decision surface; the plugin, MCP server and studio call it.

| Group | What it covers |
|---|---|
| `chain` | `probe`, `status`, `deploy-status`; `call` is signed and CLI-only. |
| `registry` | `list`, `get`, `graph`, `verify`, `drift`. |
| `design` | `check`, `validate`, `report`; `--path` or `--stdin`. |
| `baseline` | `plan`, `preflight`, `keygen`, `fund`, `run`, `verify`. |
| `formal` | `check`, `sync`. |
| `deploy` | `plan`; `execute` is gated and CLI-only. |
| `project` | `status` — read-only scaffold/test/model/deployment badges. |
| `check` | Run a generated project’s `static`, `formal` or `full` Makefile gates. |
| `new` | Plan or apply a `full`/`headless` skeleton. |

Tooling: `tools/launch_dsh.py`, `tools/devnet.py`, `tools/package_release.py`,
`tools/check_registry.py`, `tools/export_skills.py`, `tools/gate_sync.py`,
`tools/vendor_install.py`, `tools/check_docs.py`.

Every command supports `--json`; flags and exit codes are in
[Command reference](docs/src/command-reference.md).

## Security model

- The studio never holds a plaintext signing key. It writes one validated `design.json`, a
  contained session skill root, provider settings through DSH settings, and the provider key
  through DSH’s credential store. The local deploy wallet is encrypted; the CLI decrypts it
  and owns signing. A UI deploy needs a read-only plan and a separate confirmation.
- Testnet execution needs an explicit campaign approval, `--allow-live`, a funded key and a
  `--confirm` token binding network, genesis and the plan digest.
- Mainnet is refused before HTTP.
- A Vibe project is marked `"demo": true`, every code file carries the `DEMO CODE`
  banner, `make demo-check` fails on an unlabelled file, and `deploy plan`/`deploy
  execute` refuse it. The demo marker is a guardrail, not a security control; it is
  removable only after SysDev/End-to-end verification.
- Interactive provider model keys are memory-only in the studio process; they are never
  written to disk or browser storage and are never printed or returned. CLI
  signing/funding keys stay under the working directory. Devnet-named keys are refused on
  live networks.
- The deploy wallet is an encrypted V3-style bundle at `<workspace>/.ops/wallet/wallet.json`
  (0600). The password is memory-only and the CLI decrypts the key in its own process;
  deploys need a read-only plan plus a separate confirmation. See
  [Wallet and deploys](docs/src/wallet.md).
- A hosted deployment is one user per process and DSH home, with the key only in that
  user's own `0600` store; `--hosted` strips server-wide provider keys from the child
  environment. See [Hosting on a server](docs/src/hosting.md).
- The executor adopts a resolvable root and never deploys a second copy of a primitive; a
  partial install stops.
- Sibling repositories are read with `git show` only; rhobuilder never edits them.

See [Security model](docs/src/security.md) and [SECURITY.md](SECURITY.md).

## Layout

- `crates/` — Rust core, registry, chain, formal, gates and CLI.
- `agents/deepseek/` — DSH plugin, studio UI, `harness.toml`, presets and procedure.
- `skills/` — canonical skill sources (`skills.toml` is the metadata source).
- `tools/` — launcher, devnet lifecycle, release packager, skill export and checkers.
- `docs/` — the mdBook manual and measured P5 evidence.
- `gates/` — canonical checkers and their hash manifest; vendored into the scaffold.
- `registry/`, `templates/`, `formal/`, `fixtures/` — catalog, scaffold, Lean and examples.

## Docs map

| Part | Entry |
|---|---|
| User manual | [User manual](docs/src/manual.md), [Modes](docs/src/modes.md) |
| Front | [Install](docs/src/install.md), [Quickstart](docs/src/start.md), [Studio tour](docs/src/ui.md), [Core concepts](docs/src/concepts.md), [Glossary](docs/src/glossary.md) |
| Studio | [Studio contract](docs/src/studio-spec.md), [Wallet and deploys](docs/src/wallet.md), [DeepSeek Harness](docs/src/dsh.md) |
| Build loop | [Workflow](docs/src/workflow.md), [Design](docs/src/design.md), [Scaffold](docs/src/scaffold.md), [Formal](docs/src/formal.md), [Registry](docs/src/registry.md), [Testing](docs/src/testing.md) |
| Operate | [DSH](docs/src/dsh.md), [Hosting on a server](docs/src/hosting.md), [Devnet](docs/src/devnet.md), [Testnet](docs/src/baseline.md), [MCP](docs/src/mcp.md), [Command reference](docs/src/command-reference.md), [Troubleshooting](docs/src/troubleshooting.md), [FAQ](docs/src/faq.md) |
| Understand | [Architecture](docs/src/architecture.md), [Security](docs/src/security.md), [Gates](docs/src/gates.md), [Evidence](docs/src/evidence.md) |
| Appendix | [Contributing](docs/src/contributing.md), [Fitness review](docs/src/review/non-technical-fitness.md), [UX red-team review](docs/src/review/ux-red-team.md) |

Build the book with `make docs-check` or `mdbook build`.

## Contributing and release

See [CONTRIBUTING.md](CONTRIBUTING.md) for invariants, checks and commit identity. Release
packaging and the no-tag-until-live-baseline policy are in
[Contributing](docs/src/contributing.md). Release notes are in [CHANGELOG.md](CHANGELOG.md);
citation metadata is in [CITATION.cff](CITATION.cff); third-party notices are in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Maintainer and licence

Originated and maintained by
[@PatrickMockridge](https://github.com/PatrickMockridge).

AGPL-3.0-only. DeepSeek Harness is MIT and is not vendored.
