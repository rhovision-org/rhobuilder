# User manual

This is the short path through rhobuilder. It assumes no prior knowledge of Rholang,
DeepSeek Harness or Lean.

## 1. Install and check

```sh
git clone https://github.com/rhovision-org/rhobuilder
cd rhobuilder
./launch-local.sh --check --json
```

`--check` is read-only. It reports the runtime, the rhobuilder CLI and the work-mode
prerequisites. A missing package is shown as `setup` with a remedy; it is never treated as
a pass. See [Install](install.md) for versions and packaged installs.

## 2. Start the studio

```sh
./launch-local.sh
```

Open the printed token URL. The first start asks for a model provider API key and a local
REV deploy wallet. The API key is stored in the DSH credential store (or browser storage
when browser mode is enabled), not in this repository; the wallet is encrypted at
`.ops/wallet/wallet.json` and its password is only held for the session. Create or import
the wallet in the same dialog. On later starts, replace the key from **Studio → Providers**
and unlock the wallet from **Studio → Deploy wallet**.

## 3. Choose a mode

Open **Studio** from the left sidebar. **Choose how you work** has three selectable cards:

| Mode | Best for | What it labels |
|---|---|---|
| **Vibe coding** | A front-end or prototype demo | Every code file carries the `DEMO CODE` banner; the project cannot deploy. |
| **Rholo SysDev** | Formal verification and design review | No demo banner; Lean/lake, Docker and a healthy devnet are preferred, and missing tools make those checks `not_run`. |
| **End-to-end** | The full build and test flow | Team roster, core skills, formal and devnet checks; it can bring the local devnet up mid-session. |

All three cards are always selectable. A mode sets the default agent family and skill pack;
family and skills live under **Advanced**. A mode change after the first turn starts a
continuity session through **Rebranch**. The studio remembers the last mode for the
workspace and shows the same mode, with warnings, in the sidebar, Studio and readiness.

See [Modes](modes.md) for the bring-up commands and the SysDev design checklist.

## 4. Ask for the app

Describe your idea in your own words. The assistant asks a few plain questions and reads the
design back before writing anything. rhobuilder reuses r-cash, r-sure, r-gen, r-share,
r-print and r-bridge through the registry. If your idea includes a standard part such as
booking, payments or escrow, that is good news: the existing primitive is wired in and the
design focuses on what your app adds. A `new` component that duplicates a protected
primitive still needs a design change or an approved override before scaffolding.

For a demo, ask for a prototype in **Vibe coding**. For a verified design, switch to
**Rholo SysDev** and expect the agent to use typed/exhaustive `match`, keep nesting at
three levels or fewer, reuse registered components and componentise the backend Rholang.

## 5. Review status honestly

The Dashboard and **Rhobuilder settings** use these labels:

- `Scaffold` — structure only.
- `Implemented` — the code path exists.
- `Tested` — a suite actually ran and passed.
- `Proved model` — a shallow Lean model; never a refinement of deployed Rholang.
- `Owed` — known missing work.
- `Not run` — the check did not execute; it is not a pass.
- `Refused` — a gate rejected the action.

## 6. Docs

The **Docs** button opens this manual at `/docs` in a new tab. The page is served by the
studio behind the same browser token. If the book has not been built, the page explains
how to run `make docs`; a release tarball ships the built manual.

## 7. Deploy safety

The studio never holds a plaintext signing key. The deploy wallet is encrypted locally; the
CLI decrypts it in its own process and owns signing. A deploy needs a read-only plan and a
separate confirmation. Funding is limited to the configured testnet faucet or devnet
validator. A demo project refuses `deploy plan` and `deploy execute`. Mainnet is refused
before HTTP. See [Wallet and deploys](wallet.md).

## Where to go next

- First launch: [Quickstart](start.md).
- Studio controls: [Studio tour](ui.md).
- Errors and missing tools: [Troubleshooting](troubleshooting.md).
- Exact CLI flags: [Command reference](command-reference.md).
