# FAQ

## What are the three modes?

**Vibe coding** is for a front-end/prototype demo with demo Rholang; it needs only the
minimum runtime and labels every code file `DEMO CODE`. **Rholo SysDev** is for formal
verification and design soundness and uses Lean 4/lake, Docker and a healthy devnet when
available. **End-to-end** is the existing all-bases flow with the same full stack. Mode is
a per-session choice; see [Modes](modes.md).

## What does Rholo SysDev need?

Lean 4.12 + lake, Docker and a healthy devnet are recommended, not a mode lock. Install
them and Re-check; `./launch-local.sh --check --work-mode sysdev --json` names
every missing tool. The studio shows SysDev as selectable with warnings and the same hints,
and the dependent checks report `not_run` until the tools are ready. End-to-end without the
stack stays End-to-end with warnings; it is never silently switched to Vibe.

## Is Vibe code deployable?

No. A Vibe project is marked `"demo": true`; every code file carries the `DEMO CODE`
banner, `make demo-check` fails on an unlabelled file, and `deploy plan`/`deploy execute`
refuse it with exit 5. Remove the marker only after SysDev or End-to-end verification.

## Where is the user manual?

The **Docs** button opens the mdBook manual at `/docs` in a new tab. It is behind the same
studio browser token. A release tarball ships the built book; a source launch builds it
when mdBook is available, and shows a `make docs` hint when it is not.

## Is rhobuilder production-ready?

The builder and devnet path are usable and measured. The public-testnet campaign is
code-complete but live-gated, and there is no live rhovision mainnet. Do not treat it as a
production deployment service.

## Has the public testnet campaign run?

No signed public-testnet deploy, faucet spend or consolidation has run. The D-1 signing
client and the single-app campaign path are implemented, but public live is still blocked:
rholo#729 is open, HTTP admission is `pending`, the December 4 client release publishes no
verified application roots, and r-share/r-print pins are `TBD-review-required`. See
[Public testnet](baseline.md#signed-path-status).

## What do P5 and P6 mean?

P5 is the measured local-devnet graph: five primitive roots, a generated app root and nine
behavioural suites. P6 is the public-testnet baseline: plan, dry-run, executor, keys and
Root verification implemented, with live execution gated.

## What is the difference between `owed`, `not_run` and `proved-model`?

- `owed` — a proof obligation not written yet.
- `not_run` — the check did not execute; it is not a pass.
- `proved-model` — a theorem about the shallow Lean model, never a refinement of deployed
  Rholang.

See [Glossary](glossary.md) and [Testing and gates](testing.md).

## Can the studio sign, fund or hold keys?

The studio never holds a plaintext signing key and never signs directly. It can create or
import an encrypted local wallet, read the public address and balance, request the testnet
faucet or devnet validator funding, and run a planned, explicitly confirmed `deploy
execute` through the CLI live gate in the host process. The wallet password is memory-only;
the encrypted bundle stays at `.ops/wallet/wallet.json` (0600). Keygen, baseline execute
and deep verify remain CLI-only with explicit gates. The UI writes one validated
`design.json` and a contained session skill root; it never writes code or a scaffold.

## Do I need DeepSeek Harness or an API key?

DSH is the chat/agent shell. The pinned DSH `0.2.2-rc.5` requires Node 24.9 or later
(`engines.node`); the launcher reports an older Node as a setup item. The CLI, checks, docs
and devnet tool work without an API key. The studio starts without one and opens a provider
setup dialog; the endpoint is prefilled and the key goes to the DSH credential store (or
browser storage when browser mode is enabled in the DSH home). A headless run needs a
provider key before it starts.

## Where do I update or replace my API key?

Use **Studio → Providers → Connect or replace key**, or the same action in **Settings →
Rhobuilder settings** and the readiness card. Leaving the key blank keeps the stored one.
The key is never shown, not even masked. Stock **Settings → Models** also works but is
easier to miss.

The launcher uses `--dsh-home`, else `DSH_HOME`, else `~/.dsh`. If a key that worked before
shows **No key**, `--check --json` reports `dshHome`, `credentialStore` and (when relevant)
`legacyKeyHome`; re-enter the key or relaunch with `--dsh-home <old-home>`.

## Do I need DeepSeek credits? What does “Request quota exhausted” mean?

That message means the provider account behind your API key is out of quota or credit. It
is not a rhobuilder limit. Top up on that provider's platform — the rhobuilder notice links
its billing/usage page — or connect a different key. DSH's account **credits/top-up** view
belongs to the DeepSeek account route, which the web overlay disables because rhobuilder
uses provider API keys.

## Are the More, Feedback or Open configuration file controls rhobuilder’s?

No. The bottom-left **More** menu, its **Feedback** link, the account credits/top-up view
and **Settings → General → Open configuration file** are DeepSeek Harness chrome.
`Open configuration file` edits DSH's settings document, not the rhobuilder key store.
Rhobuilder docs and the issue tracker are linked from **Settings → Rhobuilder settings**.

## Can I change the model, permission or mode during a session?

Yes for the model, reasoning effort, permission, mode and skills. Model and permission
change in place; a skill toggle applies from the next turn. DSH locks an agent preset after
the first turn, so changing the mode or agent family opens a **Rebranch**: a new session in
the same workspace with an editable continuity brief. The old session stays intact. The
last requested mode is remembered per workspace.

## Should I use the tarball or the source checkout?

Use the tarball for a self-contained binary plus registry/templates/UI/tools. Use the source
checkout to work on the builder itself or run the full test suite. See [Install](install.md).

## Why was my design refused?

Most often it introduces a `new` component that duplicates a protected commodity primitive
(accounts, payments, escrow, insurance, booking, provenance, publishing, bridge). Reuse the
existing primitive through an adapter, or record an explicit approved override with a
reason. See [Design and reuse](design.md).

## Can I deploy to mainnet?

No. The mainnet profile exists but refuses deploys before HTTP; there is no live rhovision
rholo mainnet.

## Does the UI need a browser token?

Yes. The web launch prints a token URL. Custom routes use DSH’s connection admission fence
and return 401 without the browser cookie. The default bind is loopback. For a shared
server, run one process per user behind a TLS reverse proxy that preserves `Host`; see
[Hosting on a server](hosting.md).

## Where is my deploy wallet stored?

At `<workspace>/.ops/wallet/wallet.json`, encrypted with your wallet password (mode 0600).
The private key is never written in plaintext and the password is held only in the studio
host process for the session. See [Wallet and deploys](wallet.md).

## Where do I start?

- Non-technical author: [Quickstart](start.md) → [Studio tour](ui.md).
- Developer: [Workflow](workflow.md) → [Command reference](command-reference.md).
- Operator: [Install](install.md) → [Local devnet](devnet.md) → [Public testnet](baseline.md).
- Maintainer: [Architecture](architecture.md) → [Contributing](contributing.md).
