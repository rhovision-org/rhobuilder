# FAQ

## Is rhobuilder production-ready?

The builder and devnet path are usable and measured. The public-testnet campaign is
code-complete but live-gated, and there is no live rhovision mainnet. Do not treat it as a
production deployment service.

## Has the public testnet campaign run?

No signed public-testnet deploy, faucet spend or consolidation has run. The r-cash
`component:account-factory` candidate is unverified and r-share/r-print pins are
`TBD-review-required`. See [Public testnet](baseline.md).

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

No. The UI writes one validated `design.json` and a contained session skill root; it never
writes code, a scaffold, a key or a deploy. Keygen, funding, signing, deploy execute,
baseline execute and deep verification are CLI-only with explicit gates. The studio shows
status and copyable commands.

## Do I need DeepSeek Harness or an API key?

DSH is the chat/agent shell. The pinned DSH `0.2.2-rc.5` requires Node 24.9 or later
(`engines.node`); the launcher reports an older Node as a setup item. The CLI, checks, docs
and devnet tool work without an API key. The studio starts without one and opens a provider
setup dialog; the endpoint is prefilled and the key goes to the DSH credential store. A
headless run needs a provider key before it starts.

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

Yes for the model, reasoning effort, permission and skills. Model and permission change in
place; a skill toggle applies from the next turn. DSH locks an agent preset after the first
turn, so changing the agent family opens a **Rebranch**: a new session in the same
workspace with an editable continuity brief. The old session stays intact.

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
and return 401 without the browser cookie. Loopback access only unless explicitly
configured.

## Where do I start?

- Non-technical author: [Quickstart](start.md) → [Studio tour](ui.md).
- Developer: [Workflow](workflow.md) → [Command reference](command-reference.md).
- Operator: [Install](install.md) → [Local devnet](devnet.md) → [Public testnet](baseline.md).
- Maintainer: [Architecture](architecture.md) → [Contributing](contributing.md).
