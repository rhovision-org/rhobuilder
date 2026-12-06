# Quickstart

This is the shortest path from a clean checkout to a validated design and a scaffold plan.
You do not need to read the registry schema or write Rholang to begin. For prerequisites
and tarball installation, see [Install](install.md).

## 1. Check the machine

```sh
python3 tools/launch_dsh.py --check --json
```

Read `setupRequired`, `modes` and each `hint`. A `setup` item is not a pass. The default
mode is End-to-end; missing Lean/lake, Docker or a devnet is a warning, so every mode stays
selectable, `--check` exits 0 and the dependent checks report `not_run`. Only a broken core
runtime leaves `setupRequired` and exits 2. A missing provider key is a `warn` for the
studio: the setup dialog will ask for one. See [Modes](modes.md) and
[Troubleshooting](troubleshooting.md).

## 2. Build and launch

```sh
cargo build -p rhobuilder-cli
python3 tools/launch_dsh.py
```

Open the printed token URL. On first start the studio asks for a provider API key (endpoint
prefilled) and a local REV deploy wallet; create one or import an RWallet/MetaMask keystore
or private key. The wallet is encrypted locally and its password is only held for the
session. The **Studio** panel chooses the mode, model, permission, agent
family and skill pack per session and during the session; **Rhobuilder** has readiness,
networks, primitives, examples, the design composer, project status and testnet preflight.
Use **Studio → Providers** to replace a key later; a `Request quota exhausted` notice means
the provider account, not rhobuilder, is out of credit. The **Docs** button opens the
manual at `/docs`. Use `--port` to avoid a collision and `--no-open` on a remote machine. For a shared
server, use one `--hosted` instance per user behind a TLS reverse proxy; see
[Hosting on a server](hosting.md). The normative contract is
[Studio contract](studio-spec.md).

Choose **Vibe coding** for a demo. It writes the `DEMO CODE` banner into every code file
and the project cannot deploy. Choose **Rholo SysDev** for formal verification or
**End-to-end** for the all-bases flow. All three are always selectable; a missing Lean,
lake, Docker or devnet is a warning and the dependent checks report `not_run`. Selecting
End-to-end without the stack still starts End-to-end and says what is degraded; nothing is
silently downgraded to Vibe. The last mode is remembered per workspace.

## 3. Start a design

Use the dashboard **Design composer** or a starter. The composer builds a
`rhobuilder.design/v1` draft, validates it through the CLI, and saves it for continuity:

- blank project → `designs/<slug>.json`;
- existing project with `.rhobuilder.json` → its root, with overwrite confirmation.

Only a validated design is written; a refused draft writes nothing. You can also ask the
assistant:

> Interview me about my app idea, one question at a time, and write a design.json.

The assistant starts from your idea in your own words, asks a few plain questions and reads
the design back before writing anything. It reuses r-cash/r-sure/r-gen/r-share/r-print by
`rho:id` and runs the reuse gate on the draft. A duplicate is usually good news: that part
already exists, so the design focuses on what your app adds. A `refuse` verdict still
blocks scaffolding until the design changes or an override is approved. See
[Design and reuse](design.md) and [Studio tour](ui.md).

## 4. Scaffold, prove, test

Plan a scaffold first; apply is a separate chat/CLI action after you approve the file
count.

```sh
rhobuilder --json new /tmp/app --design designs/<slug>.json --template headless --plan
rhobuilder --json new /tmp/app --design designs/<slug>.json --template headless --apply
rhobuilder --json project status --project /tmp/app
```

`project status` reports `Scaffold`, `Implemented`, `Tested`, `Proved model`, `Owed`,
`Not run` and `Refused` from project files and recorded evidence. A saved design is `Draft`
until scaffolded. `make check` is static; `make formal-check` needs Lean; devnet suites
require a healthy devnet and otherwise report `not_run`. See [Scaffolding](scaffold.md) and
[Testing and gates](testing.md).

## 5. Devnet and deploy

The safe local lifecycle is CLI-only:

```sh
python3 tools/devnet.py status --json
python3 tools/devnet.py start --json
python3 tools/devnet.py up --execute --consent local-devnet  # recreate a broken/missing devnet
python3 tools/devnet.py onboard --json          # dry run
python3 tools/devnet.py onboard --json --execute  # devnet only
```

`start` only starts the existing `devnet-bootstrap`; it never creates, resets or removes a
container or volume. `up` recreates a broken or missing devnet from an RNodeRust checkout
after explicit consent, removes stopped devnet containers and keeps their volumes; it never
deploys, signs or onboards. `onboard` reuses keygen, funding, the baseline install and deep
verify under explicit `--execute`. See [Local devnet](devnet.md).

The **Deploy wallet** card can create/import the local wallet, read the REV balance,
request the testnet faucet, and run a planned, explicitly confirmed `deploy execute` through
the CLI live gate. Baseline runs and deep verify remain CLI-only; use the copyable commands
in the dashboard. Mainnet is refused; testnet needs the confirmation token and a funded
address. See [Wallet and deploys](wallet.md), [Public testnet](baseline.md) and
[Security model](security.md).

## What is real

- P5 devnet: five primitive roots and a generated app are measured and verified; nine suites
  pass.
- P6 testnet: plan/dry-run/executor are implemented; the first release is read-only and
  live signing is gated and has not run. The December 4 client release publishes no
  verified application roots, including r-cash account-factory. See
  [Public testnet](baseline.md#signed-path-status).
- Generated scaffolds are not finished apps. `owed` is a real status; `proved-model` is a
  shallow model, never a Rholang refinement.

## Next

- [Studio tour](ui.md) — what the dashboard shows.
- [Core concepts](concepts.md) — primitives, roots, statuses.
- [Command reference](command-reference.md) — flags and exit codes.
