# Studio tour

The DSH web launch is branded **rhobuilder — rholo dApp studio**. It is the primary
product surface: launch once, connect a provider, and choose the model, permission, agent
family and skills per session. The normative contract is [Studio contract](studio-spec.md).

## Launch

```sh
./launch-rhobuilder.sh                 # packaged install
python3 tools/launch_dsh.py            # source checkout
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
  - **Mode** — Vibe coding, Rholo SysDev or End-to-end. The card shows Available/Locked,
    the missing tools, the launcher hint, **Re-check** and a Docs link. Required skills
    for the mode are enabled and cannot be removed. A mode change after the first turn
    uses Rebranch; the last mode is remembered per workspace.
  - **Session** — model, reasoning effort and permission for the active session. Model and
    permission change in place; the next turn uses them.
  - **Agent family** — `team` (planner → contracts/proof/delivery leads → per-skill
    specialists → reviewer), `pair` (architect + reviewer) or `solo`. Start a session here.
    After the first turn, changing the family opens **Rebranch**: an editable continuity
    brief and a new session in the same workspace; the old session remains.
  - **Skills** — the full catalog with the `core`, `formal`, `review`, `vibe`, `sysdev`
    and `full` packs. The active set is exported to a session-scoped root; a toggle applies
    from the next turn. `rhobuilder-build` and `rhobuilder-mode` are always included.
  - **Providers** — the preloaded provider list with a **Key stored / No key** badge,
    **Connect or replace key**, a billing/usage link and the launcher credential-store path.
    The key is entered in the setup dialog or `Settings → Models`, never returned by the
    studio API.
- **Rhobuilder dashboard**:
  - **Readiness** — a local report with **Re-check**, **Show checks**, per-row **Show fix**
    and **Copy**, a mode-availability line and `modeNotice`, and **Set up provider** for
    the key/provider rows. Checks not required by the selected mode are marked optional.
  - **Networks** — devnet local, testnet gated, mainnet refused.
  - **Primitive graph** — 16 primitives, 5 cross-app edges and owner counts.
  - **Design composer** — build a `rhobuilder.design/v1` draft, validate it in memory, then
    save it as `design.json` for continuity. Blank project: `designs/<slug>.json`; existing
    project: its root, with overwrite confirmation.
  - **Examples** — bookable-service, payments-ledger, duplicate-escrow. “Plan scaffold
    (no writes)” returns the file count; applying is a separate, explicitly confirmed chat
    action.
  - **Project status** — `Scaffold`, `Implemented`, `Tested`, `Proved model`, `Owed`,
    `Not run`, `Refused`, plus `Draft` for a saved workspace design. These come from project
    files and recorded evidence, not a fresh `make`.
  - **Measured evidence** — P5 records with suite statuses and a raw-JSON disclosure.
  - **Testnet campaign** — read-only blockers and approval checkpoints; no execute action.
  - **Truthful status** — P5 measured, P6 gated, generic arms `owed`.
  - **CLI handoff** — copyable devnet lifecycle, keygen/fund/install/deploy/baseline
    commands.
- **Docs** button in the Dashboard, Studio and Rhobuilder settings headers. It opens the
  mdBook manual at `/docs` in a new tab. The route is behind the same browser token; if
  the book is not built, the page says `make docs`.
- Plain labels: `Ready`, `Setup required`, `Not running`, `Draft`, `Scaffold`, `Owed`,
  `Not run`, `Gated`, `Refused`, `Not checked`, `Available`, `Locked`, `Optional`.

## Providers

On first start, if no route can serve a request, the setup dialog opens. Choose a provider;
its endpoint is prefilled. Paste the key; it goes to the DSH credential store. A key
already stored may be left blank. The composer stays blocked until a model is routable, and
the studio selects the provider's declared default model.

The same dialog is always available from **Studio → Providers**, the readiness card and
**Settings → Rhobuilder settings**. This is the route to replace an expired key or switch
providers after first run; stock **Settings → Models** remains a fallback. The dialog shows
**Key stored** or **No key**, never the key or a masked preview.

`Request quota exhausted` is a provider-account limit, not a rhobuilder limit. The studio
replaces DSH's generic `QUOTA` toast with a notice that links the provider's billing/usage
page and offers **Connect or replace key**. DSH's own account-balance notice
(`ACCOUNT_QUOTA`) is left alone; that account route is disabled in the web overlay because
rhobuilder uses provider API keys.

The provider table lives in `agents/deepseek/harness.toml` and includes the billing and
docs URLs. A web launch deliberately does not write provider rows into the overlay, because
an overlay config would shadow later settings writes. The studio API returns declarations
only: label, route, endpoint, model list, billing/docs URLs and the credential ref name.

## What belongs to DSH

The bottom-left **More** menu, its **Feedback** link, the **credits/top-up** account view
and **Settings → General → Open configuration file** are DeepSeek Harness chrome. The
feedback form is DSH's. `Open configuration file` edits DSH's settings document
(model/provider configuration); it is not the rhobuilder key store and cannot be moved
without forking DSH. Use **Studio → Providers** for the rhobuilder key. Rhobuilder docs and
the issue tracker are linked from **Settings → Rhobuilder settings**.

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

The UI never signs, funds or holds keys. Signed operations stay in the terminal with
explicit gates. Custom routes use DSH’s connection admission fence and return 401 without
the browser cookie. See [Security model](security.md) and
[Architecture](architecture.md).

## Branding

The title/favicon/description are applied through the supported `webServer.tapIndex`
transform, not by editing DSH’s minified dist. The mark is an original SVG in
`agents/deepseek/ui/assets`; the CSS uses `--dsw-alias-*` tokens with rhobuilder accents.
Text, form fields, buttons and badges use the label, error/warn/success, border and layer
tokens, so dark theme gets light text and light theme gets dark text. Do not hard-code a
single theme’s ink or paper colour. Do not fork `@deepseek-ai/dsh-web-frontend`.
