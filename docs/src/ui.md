# Studio tour

The DSH web launch is branded **rhobuilder — rholo dApp studio**. It is the primary
product surface: launch once, connect a provider, and choose the model, permission, agent
family and skills per session. The normative contract is [Studio contract](studio-spec.md).

## Launch

```sh
./launch-local.sh            # local studio (package or source checkout)
```

There is no `web`/`headless` choice and no required mode flag. The launcher pins the
checkout as the DSH workspace, exports the active skill pack, and starts the web profile.
It uses `--dsh-home`, else `DSH_HOME`, else the stable user-level `~/.dsh`, so the key
survives upgrades and checkout changes. `--port` avoids a collision, `--no-open` is useful
on a remote machine, and `--workspace` opens another registered workspace. `--work-mode
vibe|sysdev|end-to-end` changes the default mode for the launch; the Studio selector is
the normal route.

Automation uses `--check --json`, `--print-config`, `--dry-run` and
`--headless --provider <slug> --model <id> "…"`. These are documented as escape hatches,
not as the normal start path.

## What the user sees

- **Studio panel** in the sidebar:
  - **Choose how you work** — three mode cards at the top: Vibe coding, Rholo SysDev or
    End-to-end. All three are selectable; missing Lean/Docker/devnet is a warning and the
    dependent checks report `not_run`. The card carries the primary **Start session**
    action, or **Rebranch** after the first turn, plus **Re-check**, a copyable fix and
    **Set up devnet** when the devnet is down. The last mode is remembered per workspace.
  - **Session** — model, reasoning effort, permission and workspace for the active session.
    Model and permission apply to the next turn. The selected model/permission are carried
    into a new session.
  - **Advanced — agent family and skill pack** — `team` (planner → contracts/proof/delivery
    leads → per-skill specialists → reviewer), `pair` (architect + reviewer) or `solo`, and
    the full skill catalog with the `core`, `formal`, `review`, `vibe`, `sysdev` and `full`
    packs. Changing either is an explicit customisation; the panel shows when it differs
    from the mode defaults and offers **Reset to mode defaults**. A toggle applies from the
    next turn. `rhobuilder-build` and `rhobuilder-mode` are always included.
  - **Providers** — the preloaded provider list with a **Key stored / No key** badge,
    **Connect or replace key**, a billing/usage link and the launcher credential-store path.
    The key is entered in the setup dialog or **Studio → Providers**, never returned by the
    studio API.
- **Rhobuilder dashboard**:
  - **Readiness** — a local report with **Re-check**, **Show checks**, per-row **Show fix**
    and **Copy**, a mode warning line and `modeNotice`, and **Set up provider** for the
    key/provider rows. Checks not used by the selected mode are marked **not used**, never
    “optional” against a hidden mode.
  - **Networks** — devnet local, testnet gated, mainnet refused.
  - **Primitive graph** — 16 primitives, 5 cross-app edges and owner counts.
  - **Design composer** — build a `rhobuilder.design/v1` draft, validate it in memory, then
    save it as `design.json` for continuity. Blank project: `designs/<slug>.json`; existing
    project: its root, with overwrite confirmation. A saved design can be loaded back into
    the composer after a browser reload and offers **Plan scaffold (no writes)** against its
    saved path. A loaded design is posted unchanged until you edit a visible field; an edit
    marks it **Unsaved changes**, warns before unload and rebuilds the draft from the form
    (fields it does not show, including extend components, are not preserved).
    Validation, save and plan actions have one in-flight request and label their own
    failures instead of sharing a generic error.
  - **Examples** — bookable-service, payments-ledger, duplicate-escrow and
    duplicate-escrow-override. “Plan scaffold (no writes)” returns the file count; applying
    is a separate, explicitly confirmed chat action.
  - **Starter chips** in the conversation hero — interview me about my idea, what existing
    blocks to reuse, review my project’s claims, and check devnet readiness.
  - **Dashboard header** — **Session controls**, **Provider setup** and **Docs** shortcuts
    beside the workspace badge.
  - **Project status** — `Scaffold`, `Implemented`, `Tested`, `Proved model`, `Owed`,
    `Not run`, `Refused`, plus `Draft` for a saved workspace design. Saved workspace rows
    add **Load into composer**, **Plan scaffold (no writes)** and **Copy path**; fixture
    rows stay informational. These come from project files and recorded evidence, not a
    fresh `make`.
  - **Measured evidence** — P5 records with suite statuses and a raw-JSON disclosure.
  - **Testnet campaign** — read-only blockers and approval checkpoints; no execute action.
  - **Truthful status** — P5 measured, P6 gated, generic arms `owed`.
  - **CLI handoff** — copyable devnet lifecycle, keygen/fund, deploy plan/execute and
    baseline run commands.
- **Docs** button in the Dashboard, Studio and Rhobuilder settings headers. It opens the
  mdBook manual at `/docs` in a new tab. The route is behind the same browser token; if
  the book is not built, the page says `make docs`.
- **Sidebar status and shortcuts** (additive DSH seats; stock chrome is not replaced):
  - a footer button above Settings shows the readiness dot and label (`Ready`,
    `Setup required`, `Checks failed`, `Unknown`); its tooltip adds the effective work
    mode and network summary, and clicking it opens the Rhobuilder dashboard;
  - the top four-dot More menu gains rows for **Rhobuilder readiness**, **Session
    controls** (with the mode suffix), **Networks** and **Docs & shortcuts**;
  - in the wide sidebar a compact work-mode chip sits above the New Session button; the
    collapsed rail is unchanged.
  These surfaces share one cached readiness/catalog/summary fetch. Loading and errors show
  `Checking...`/`Unknown`, never `Ready`. See [Sidebar shortcuts](#sidebar-shortcuts).
- Plain labels: `Ready`, `Ready with warnings`, `Setup required`, `Checks failed`,
  `Unknown`, `Warnings`, `Selectable`, `Draft`, `Scaffold`, `Owed`, `Not run`, `Gated`,
  `Refused`, `Not checked`, `not used`.

## Providers

On first start, if no route can serve a request, the setup dialog opens. Choose a provider;
its endpoint is prefilled. Paste the key; it is held in process memory only and is not
written to disk or browser storage. A key
already stored may be left blank; the primary button then reads **Save … settings**. A
successful save shows a notice, and if the wallet still needs a step the dialog says so
instead of silently staying open. The composer stays blocked until a model is routable, and
the studio selects the provider's declared default model.

The same dialog is always available from **Studio → Providers**, the readiness card and
**Settings → Rhobuilder settings**. This is the route to replace an expired key or switch
providers after first run. The dialog shows **Key stored**, **No key** or **Key status
unavailable**, never the key or a masked preview. **Skip for now** closes first-run setup;
readiness keeps the honest warning. The audit that fixed the launch dead end is the
[user-facing dead-end audit](review/dead-end-audit.md).

`Request quota exhausted` is a provider-account limit, not a rhobuilder limit. The studio
replaces DSH's generic `QUOTA` toast with a notice that links the provider's billing/usage
page and offers **Connect or replace key**. DSH's own account-balance notice
(`ACCOUNT_QUOTA`) is left alone; that account route is disabled in the web overlay because
rhobuilder uses provider API keys.

The provider table lives in `agents/deepseek/harness.toml` and includes the billing and
docs URLs. A web launch deliberately does not write provider rows into the overlay, because
an overlay config would shadow later settings writes. The studio API returns declarations
only: label, route, endpoint, model list, billing/docs URLs and the credential ref name.

## Studio session and sign-out

If the tab slept or the connection dropped, the studio blocks the composer and shows a slim
banner while it reconnects, is offline or cannot reach the studio; **Try again** and
**Reload** are in the banner. When the session is signed out or a hosted studio is asleep, a
centered **Signed out** / **Studio asleep** dialog appears instead. Its primary action is
**Sign in again**: a hosted studio opens its account page, while a local studio (or a hosted
studio without an account page) asks you to paste the sign-in link the launcher printed.
The link is validated for this studio, used once to set the browser cookie, and is not
stored. **Stay signed out** leaves a small banner; close or reload the tab to clear the
cached conversation from the screen. A raw transport error in the transcript means the
prompt did not run, not that saved work was lost.

**Settings → Rhobuilder settings → Studio session** shows whether this is a local or hosted
studio (and the hosted idle window, when known) and offers **Sign out of this browser**. Sign
out clears this browser's cookie in place and shows the signed-out dialog; it does not unload
the studio, stop it or rotate its launch token. Chats and designs stay saved. Restarting the
studio changes its sign-in link but does not sign out browsers that already hold a cookie. See
[Hosting on a server](hosting.md) and [Troubleshooting](troubleshooting.md).

## Wallets and providers: two independent paths

First run asks for two independent things: an AI model provider (API key, stored in the DSH
credential store) and a crypto wallet (rholo REV). Either can be skipped; the wallet never
blocks chat, and a provider-declarations failure shows its own error and Retry without
hiding the wallet path.

The **Deploy wallet** card has three blocks:

- **Connected wallet (read-only)** — connect MetaMask or Brave Wallet. The card derives the
  matching REV address, shows its balance per network and offers the one-click testnet
  faucet. The extension cannot sign rholo deploys; the copy says so.
- **Deploy wallet (CLI-owned)** — create/import/unlock the encrypted local wallet at
  `<workspace>/.ops/wallet/wallet.json` (mode 0600), see its address and balance, request
  the faucet, and run **Plan deploy** / **Execute deploy**. The password is held only in
  the studio host process for the session; a restart leaves the wallet **Locked**, which is
  not a setup failure. Mainnet is shown unavailable until a live profile exists.
- **Generated test wallet** — **Create test wallet & get test REV** creates a fresh wallet,
  downloads an encrypted V3 keystore backup, then requests the faucet. The faucet reports
  `requesting → accepted → waiting → funded`, with Cancel and Retry.

A network selector (devnet, testnet; mainnet disabled with the profile reason) sits above
the blocks and drives both balances. Locking the wallet clears the password. See
[Wallet and deploys](wallet.md).

## What belongs to DSH

The bottom-left **More** menu, its **Feedback** link, the **credits/top-up** account view
and **Settings → General → Open configuration file** are DeepSeek Harness chrome. The
feedback form there is DSH's. `Open configuration file` edits DSH's settings document
(model/provider configuration); it is not the rhobuilder key store and cannot be moved
without forking DSH. Use **Studio → Providers** for the rhobuilder key. Rhobuilder docs and
the issue tracker are linked from **Settings → Rhobuilder settings**.

Rhobuilder adds its own rows and buttons to supported DSH sidebar seats. It does not
replace DSH's collapsed-sidebar expand badge or the account-notification area above the
bottom-left More; both are single-occupant seats, and claiming them would hide DSH's
update/connection state and account notices.

The first-run **Preview Notice** is also DSH's. Rhobuilder only turns its feedback phrase into
a link to the rhobuilder [feedback form](feedback.html); if a DSH update rewords the notice,
the phrase stays plain text. Messages go to the
[server owner's feedback inbox](public-hosting.md#feedback-inbox).

## Sidebar shortcuts

The sidebar keeps rhobuilder state visible outside the two main panels:

| Surface | Shows | Click |
|---|---|---|
| Footer button (above Settings) | Readiness dot and label; tooltip adds work mode and networks | Opens **Rhobuilder** readiness |
| More menu → Rhobuilder readiness | `Ready` / `Setup required` / `Checks failed` / `Unknown` | Opens **Rhobuilder** |
| More menu → Session controls | Effective work mode, including `<mode> · warnings` | Opens **Studio** |
| More menu → Networks | `devnet local · testnet gated` | Opens **Rhobuilder** |
| More menu → Docs & shortcuts | — | Opens this page in a new tab |
| New Session chip (wide sidebar) | Effective work mode or `<mode> · warnings` | Opens **Studio** |

The footer button is a 36×36 status mark in the collapsed rail: colour plus shape (circle,
diamond, triangle or ring), so it is not colour-only. The New Session chip is omitted
there, so the 38px New Session row is unchanged. All surfaces use the DSH theme tokens and
follow the light/dark switch. Dialogs trap Tab, close on Escape and return focus to the
control that opened them; wallet and keystore controls have accessible names.

The status is a hint, not a substitute for the dashboard. The Dashboard and the sidebar
share one readiness/catalog/summary store; **Re-check** forces that store so both surfaces
update together instead of reading the host’s 20-second cache. The footer and the readiness
row use the same store.

## Save containment

The composer validates through `rhobuilder design validate --stdin`; a refused draft writes
nothing. The target is either `designs/<slug>.json` under the workspace (default installation
root; override with `RHOBUILDER_WORKSPACE`) or a relative existing project with a
`.rhobuilder.json` marker. Absolute paths, `..`, symlink escapes and non-project directories
are refused. Writes are atomic, mode `0644`, and an existing file needs explicit overwrite
confirmation.

The Studio panel may additionally materialize the active skill set under
`.dsh/studio/sessions/<token>/skills` (or the shared `.dsh/skills` fallback). That write is
contained: the token is validated, the root is checked against the studio directory, and
only `*/SKILL.md` directories inside that root are pruned. No code, scaffold, key or deploy
write exists.

## Safety boundary

The UI never signs or holds a plaintext key. The deploy wallet is an encrypted local file;
the CLI decrypts it in its own process, and a deploy needs a read-only plan plus a separate
confirmation. Funding is limited to the configured testnet faucet or devnet validator. The
wallet password is memory-only. Custom routes use DSH’s connection admission fence and
return 401 without the browser cookie. See [Wallet and deploys](wallet.md),
[Security model](security.md) and [Architecture](architecture.md). For a shared server, run
one process per user behind a TLS reverse proxy that preserves `Host`; see
[Hosting on a server](hosting.md).

## Branding

The title/favicon/description are applied through the supported `webServer.tapIndex`
transform, not by editing DSH’s minified dist. The icon,
favicon and logo lettering are SVGs in `agents/deepseek/ui/assets`. The icon is also copied to
`theme/favicon.svg` (manual) and `docs/src/rhobuilder-icon.svg` (feedback form); a test keeps
all the icon copies identical. The CSS uses `--dsw-alias-*` tokens with rhobuilder accents.
Text, form fields, buttons and badges use the label, error/warn/success, border and layer
tokens, so dark theme gets light text and light theme gets dark text. Do not hard-code a
single theme’s ink or paper colour. Do not fork `@deepseek-ai/dsh-web-frontend`.
