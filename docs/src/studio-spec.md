# Studio contract

This chapter is the authoritative contract for the integrated rhobuilder studio. It is
normative: **MUST**, **MUST NOT**, **SHOULD** and **MAY** carry their usual meaning. The
machine-readable identifier is `rhobuilder.studio-spec/v1`.

The studio is one product surface. A user launches it once, connects a model provider,
and then chooses the model, permission, skills, agent family and workspace per session.
Nothing that the studio exposes is locked behind a launcher mode or a command-line flag.

## Purpose and scope

`rhobuilder` turns an idea into a design, a scaffold, a checked project and a deploy plan
for a rholo dApp. The studio is the UI-first path through that loop. The CLI, plugin and MCP
server remain supported automation surfaces, but they are not alternative products.

This contract covers:

- the single launch path and its automation escape hatches;
- the session lifecycle and what may change during a session;
- the skill catalog, packs and active-set materialization;
- provider and API-key onboarding, with preloaded endpoints;
- the planner → leads → specialists coordination model;
- the write and secret boundaries of every studio surface.

It does not redefine the design document, the reuse gate, the canonical gates or the chain
semantics. Those remain authoritative in [Design and reuse](design.md),
[Canonical gates](gates.md) and [Security model](security.md).

## Goals

1. **One launch.** A user runs the launcher with no arguments and reaches the studio. There
   is no user-facing `web`/`headless`, `--study`, `--skills` or `--with-mcp` choice.
2. **Everything in the UI.** Provider/model, reasoning effort, permission mode, skill pack,
   agent family, workspace and session actions are visible and selectable in the studio.
3. **Per-session choice.** Every new session carries an explicit profile; defaults are
   visible and overridable.
4. **Mid-session change where the runtime allows it.** Model, reasoning effort, permission
   and skills change in place. Agent family changes through a one-click, context-preserving
   rebranch. Nothing pretends to be a hot swap when it is not.
5. **Two-key onboarding at launch.** The start dialog asks for the provider API key (with
   endpoints preloaded) and, when no deploy wallet exists, the local REV wallet; either
   may be skipped with an honest readiness warning. A configured but locked wallet is not
   a setup failure: it does not gate the composer and is unlocked on demand.
6. **One coordination model.** The default agent roster is a planner, domain leads,
   per-skill specialists and a reviewer. Solo and pair profiles remain available so a user
   can downshift without relaunching.
7. **Truthful state.** `owed`, `not_run` and `refused` are first-class outcomes, not errors
   to hide.

## Non-goals

The studio MUST NOT sign, hold plaintext key material, display a credential value, or move
value without an explicit plan and confirmation. It MAY keep an encrypted local deploy
wallet and invoke the CLI's existing live gate for a confirmed testnet deploy
([Wallet](wallet.md)); the private key never leaves the CLI process. It MAY connect an
injected EIP-1193 wallet **read-only** to derive and display the REV address, read the
balance and request the testnet faucet; it MUST NOT ask that wallet to sign a deploy, a
challenge or any transaction. It MUST NOT offer
mainnet deploys, a shared multi-tenant DSH process, or a fork of the DSH web front end.
Public multi-user hosting is supported only as one isolated DSH instance per authenticated
user behind the public control plane; the process, `DSH_HOME`, workspace and credential
store remain per-user. A
hosted deployment is supported only as one user per process and `DSH_HOME`, behind a TLS
reverse proxy ([Hosting](hosting.md)). It MUST NOT replace the CLI's explicit live gates or
the MCP server's read-only contract. It MUST NOT silently rewrite a project, a sibling
repository or a generated contract.

## UX principles

- **One entry point.** The launcher opens the studio. Automation flags are documented in
  one place and never appear in the first-run path.
- **Progressive disclosure.** The dashboard carries the build loop; the Studio panel
  carries session controls; advanced details (raw evidence, tokens, capability probes) are
  revealed on demand.
- **Recoverable changes.** Switching agent family opens a new session and leaves the old
  one intact. Skill and model changes are reversible.
- **Contained writes.** Every write has a named root and an explicit refusal path. The
  studio never writes a signing key, a contract, a scaffold or a deploy; a provider key goes
  only through the DSH credential seam; interactive provider keys are memory-only and are
  never written to disk or browser storage ([User key security](key-security.md)).
- **Honest labels.** A control that applies from the next turn says so. A preset that
  cannot be swapped says so and offers the rebranch instead.

## Launch model

```text
launch-local.sh                (local: package or source)
              │
              ▼
        DSH web profile + rhobuilder overlay
              │
              ├── studio UI + rhobuilder plugin + read-only MCP
              ├── pinned checkout workspace
              └── all agent families and the full skill catalog mounted
```

The launcher MUST start the web studio when given no mode argument. It MUST pin
the checkout as the DSH workspace so that `AGENTS.md` and `.dsh/skills` are discovered.
It MUST use one authoritative DSH home: `--dsh-home`, else `DSH_HOME`, else the stable
user-level `~/.dsh`. A checkout-local `.dsh-home` from an earlier release MAY be used for
one launch when it is the only home that stores the selected provider key, and the launcher
MUST name that legacy path and the migration choice. It MUST NOT copy credential values.

Automation escape hatches are supported but are not the product:

| Command | Use |
|---|---|
| `--check --json` | Read-only readiness envelope; never launches DSH. |
| `--print-config [web]` | Print the generated overlay; never launches DSH. |
| `--dry-run` | Print the overlay and argv; write nothing. |
| `--headless --provider <slug> --model <id> "…"` | One-shot scripted run; requires a key. |

`--headless` and `--check` MUST NOT be presented as the normal start path. `--study` is
retired; passing it MUST fail with a migration hint that names `--preset`.

## Readiness and setup

The Rhobuilder dashboard MUST read as a workspace, not a settings page. The readiness card
MUST expose a **Re-check** action and collapse its technical rows behind **Show checks**.
Each row with a launcher hint MUST reveal that hint under **Show fix** and offer **Copy**.
Provider rows (`api-key`, `providers`) MUST offer **Set up provider**, which opens the same
provider dialog as the Studio panel. The dashboard MUST link to the Studio panel, and the
Studio panel MUST link back.

## Session model

A session is a DSH conversation bound to one workspace and one agent preset. The studio
MUST show the active session profile and MUST make the following choices available.

| Capability | Per session | During session | Mechanism |
|---|---|---|---|
| Provider + model | yes | yes | `remote.session.selectModel` |
| Reasoning effort | yes | yes | `remote.session.selectModel` |
| Permission mode | yes | yes | `session.command('/permission <preset>')` |
| Skills | yes | yes, from the next turn | watched per-session skill root |
| Agent family | yes | **rebranch** | new session + editable continuity brief |
| Workspace | yes | new session | `sessions.create({workspaceId})` |
| MCP / tools | yes | new session or rebranch | preset composition; MCP is mounted read-only by default |
| Design/project context | persists | persists | `design.json` and project files |

Constraints:

- The permission control MUST offer `read-only` and `workspace-write`. It MUST NOT offer
  `danger-full-access`.
- An agent family selected before the first turn MAY be applied directly. After the first
  turn, DSH refuses a preset swap; the studio MUST offer a rebranch and MUST NOT claim a
  hot swap.
- A skill toggle rewrites a watched directory. The studio MUST label it "applies from the
  next turn" and MUST NOT claim the current turn changed.
- Changing workspace is a new-session action. The studio MUST NOT move an existing session.

The logical profile is:

```json
{
  "schema": "rhobuilder.session-profile/v1",
  "workspace": "<registered workspace path>",
  "provider": "deepseek-official",
  "model": "deepseek-flash",
  "reasoningEffort": "high",
  "permission": "workspace-write",
  "family": "team",
  "skills": ["rhobuilder-rholang", "rhobuilder-dapp-design"],
  "mcp": true
}
```

The profile is a view over DSH settings, credentials and session projection. It is not a
second source of truth.

### Rebranch

A rebranch MUST:

1. read a bounded excerpt of the source session;
2. build an editable brief containing the objective, decisions, open work and file or
   design references, capped at approximately 12 KiB;
3. create a new session in the same workspace with the selected family and skills;
4. send the brief as the first user message;
5. leave the source session intact and show its id;
6. label the action as a continuity rebranch, not a preset switch.

## Skill model

Skills are Markdown files with a model-visible description. They are not executable code.
The catalog lives in `skills.toml`; the active set is what the session's skill root
contains.

- **Catalog.** Every `[[skill]]` entry with `name`, `description` and `path`. The catalog
  MAY be larger than one session's prompt budget.
- **Packs.** Named subsets in `skills.toml` (`core`, `formal`, `review`, `full`). `core` is
  the default and carries the build loop. A user MAY select a pack or an individual set.
- **Active set.** Only the selected skills are exported to the session root. The hard cap
  applies to the exported set, not the catalog size.
- **Materialization.** The launcher writes `.dsh/skills` and `$DSH_HOME/skills`. A studio
  session MAY use a token-scoped root
  `.dsh/studio/sessions/<token>/skills`, materialized from the validated catalog.
  With the default `~/.dsh` home, `$DSH_HOME/skills` is the user-level DSH skill root;
  other DSH sessions in that home will see the exported rhobuilder skills. Pruning is
  restricted to `rhobuilder-*` directories; other apps' skills are never deleted.
- **Freshness.** `dsh-skill-filesystem` watches skill roots. A rewrite invalidates the
  catalog; the next turn sees the change. The studio MUST describe that latency.
- **Concurrency.** Two sessions with different skill sets SHOULD use different token-scoped
  roots. If the runtime cannot register a scoped preset, the fallback MAY use a shared
  family root and MUST warn that concurrent sessions share their skill set.
- **Validation.** A name that is not in the catalog is refused with `400` and nothing is
  written. A path that escapes the contained root is refused.

Critical platform rules MUST stay inline in each `SKILL.md`. DSH does not auto-read
`references/`.

## Provider model

Providers are declarative. A provider entry names a route, an endpoint, an environment
reference and its models. The studio MUST preload the endpoints; the user is not expected
to know them.

```toml
[providers.deepseek]
label = "DeepSeek"
route = "llm-deepseek"
provider = "deepseek-official"
api_key_env = "DEEPSEEK_API_KEY"
base_url = "https://api.deepseek.com/anthropic"
api = "anthropic-messages"
default_model = "deepseek-flash"
models = ["deepseek-flash", "deepseek-v4-pro"]
```

A route that starts with `llm-pi-ai` writes to the settings namespace
`llm-pi-ai.providers.<provider>`; `llm-deepseek` writes to `llm-deepseek`. A custom gateway
MAY be configured with a user-supplied base URL and model id.

On a web launch:

- The studio MUST start even when no key is configured.
- The overlay MUST NOT configure the provider rows; an overlay config shadows later
  settings writes.
- The overlay MUST disable the account route and leave the default model empty.
- The SetupGate MUST appear when the model catalog has no groups.
- The composer MUST stay blocked until a model is routable.
- Once a catalog exists, the studio SHOULD select the provider's declared default model.
- The Studio panel MUST let the user connect or update a provider at any time. The same
  action MUST be reachable from the readiness card and the Rhobuilder settings section.
  A blank key keeps the stored key; a key is never shown, not even as a masked preview.
- The studio MUST show whether each declared provider has a stored key and MUST link to
  the provider's billing/usage page when declared in `harness.toml`.
- When DSH reports `QUOTA` for an API-key provider, the studio SHOULD replace the generic
  quota toast with a notice that names the provider-account limit, links to billing and
  offers **Connect or replace key**. It MUST leave DSH's `ACCOUNT_QUOTA` notice alone.
- The studio MUST NOT claim that DSH's account **More**, **Feedback**, **credits/top-up**
  or **Settings → General → Open configuration file** controls are rhobuilder features.
  `Open configuration file` edits the DSH settings document; it is not the key store.
- A user-level `~/.dsh` home is shared with other DSH apps. The studio MUST document that
  exported skills and non-provider records in that home are visible to those sessions;
  interactive provider keys are not stored there.
- A hosted launch MUST use one process and one `DSH_HOME` per user. `--hosted` MUST require
  explicit `--dsh-home` and `--workspace`, MUST remove every declared provider key ref from
  the child environment, and MUST NOT inspect another user's home. Interactive provider keys
  are memory-only in that user's process and are not persisted to a file or browser store.

Secrets:

- The key MUST be provided through the DSH credential seam and held in process memory for
  interactive use, never written to the repository, a design file or `.credentials.yaml`.
- The key MUST NOT be logged, returned by a host route, placed in a URL, placed in a child
  environment, or persisted in browser storage. Legacy file-backed provider refs are
  purged with a rotation warning.
- `credentials.describe` returns configured/unconfigured state, never values.
- The key input MUST be a password field and MUST be cleared on success.

## Wallet and deploys

The deploy wallet is local and encrypted; it is not a second provider credential.

- The wallet file is a password-encrypted bundle of the ops keys under
  `<workspace>/.ops/wallet/wallet.json`, mode 0600. The public deployer address is stored
  beside the ciphertext; the plaintext keys are never written to disk.
- The startup dialog requests the provider API key and the wallet together. A user MAY
  create a wallet, import an RWallet/MetaMask v3 keystore, or import a private key; the key
  becomes the deployer and the remaining ops roles are generated locally.
- The wallet password is entered at startup, held only in the studio host process memory,
  and is never written, logged, returned in a response or placed in a URL. Lock (or process
  exit) clears it. The host never decrypts the private key; it passes the password to the
  fixed CLI on stdin.
- The startup dialog presents two independent paths: the provider API key and the crypto
  wallet. Each MAY be skipped; a provider-declarations failure MUST NOT suppress, block or
  hide the wallet section, and a missing wallet MUST NOT block chat.
- An injected EIP-1193 wallet MAY connect read-only (`eth_requestAccounts` only). The host
  derives the REV address with the pinned SDK's `rev_address_from_eth_address`, reads the
  address balance and requests the faucet. The studio MUST NOT call any signing,
  transaction or chain-switching method on that provider.
- **Create test wallet & get test REV** creates a fresh CLI wallet, downloads a standard
  single-key V3 keystore for the deployer key, then requests the faucet. The download is
  ciphertext under the wallet password; see the explicit export exception below.
- Address and REV balance are public reads. Testnet funding is the public faucet (one drip
  per address); devnet funding uses the local validator. A faucet request is not a deploy
  and does not require an approved campaign; a testnet deploy still does. Mainnet
  funding/deploy is refused until a live mainnet profile exists.
- The faucet UI reports a bounded state machine (`requesting → accepted → waiting →
  funded`) with Cancel and Retry. A deploy id is not proof of funding; only an observed
  balance above the starting balance is.
- A deploy MUST first return a read-only plan and its confirmation token. Execution MUST be
  a separate explicit confirmation, use the host's stored plan token (not a client-supplied
  one), and run `deploy execute --wallet` with fixed flags. The CLI owns signing and the
  live gate; the host does not sign.
- No arbitrary REV transfer, staking or history surface is offered in this scope.

## Agent coordination model

The default family is **team**: planner → domain leads → per-skill specialists → reviewer.

```text
planner
├── lead: contracts   (rholang, rho-calculus, coc-types, dapp-design, reuse)
├── lead: proof       (lean4)
├── lead: delivery    (testing, deploy, standards, platform, coordination, studio ops)
└── reviewer          (crosscutting verification; leaf)
```

- The planner owns the plan, selects a lead, and composes the final answer.
- A lead delegates only to its own group's specialists and does not report outside the
  planner.
- A specialist is scoped to one skill and MUST NOT delegate.
- The reviewer is a leaf.
- Delegation depth is 2. The active-subagent pool is bounded by `max_active_subagents`.
- The team task limit is `[studio.families.team].max_tasks`.
- A team-on-team preset MUST be refused by the `allowedAgentPresets` and `maxDepth`
  configuration.

The studio MUST also offer:

| Family | Shape | Use |
|---|---|---|
| `team` | planner → leads → specialists → reviewer | Full build |
| `pair` | architect → reviewer | Fast review of a design or contract |
| `solo` | architect only | Small edits and questions |

The family roster MUST be mounted at launch so that a session can select it without a
relaunch. The stock Agent Teams board remains the coordination surface; the studio selects
the family and reports the active preset.

## Work modes

The studio MUST expose three per-session work modes:

| Mode | Family default | Skill floor | Warnings when absent | Demo |
|---|---|---|---|---|
| `vibe` | `solo` | `vibe` | core runtime only | yes |
| `sysdev` | `pair` | `sysdev` | Lean 4/lake, Docker/devnet | no |
| `end-to-end` | `team` | `core` | Lean 4/lake, Docker/devnet | no |

- `default_work_mode` is `end-to-end`; the studio MUST remember the last requested mode in
  `<workspace>/.dsh/studio/preferences.json` (mode only, no secret) and MUST select it
  exactly, with warnings. It MUST NOT silently fall back to Vibe.
- All three modes MUST be selectable at all times. Missing Lean/lake/Docker/devnet are
  warnings; their checks report `not_run`. Only a broken core runtime (Node, DSH,
  rhobuilder, plugin, UI, skills, registry, templates, Python) can make the launcher leave
  `setup_required`.
- Mode-required skills are a floor. The UI disables their removal and the host re-adds
  them server-side.
- `POST /studio/preset` MUST accept any known mode and return
  `{mode, requestedMode, selectable, degraded, warnings, missing, hint, modeNotice}`.
  Unknown modes return `400`. It MUST NOT return `409` for a missing runtime tool and MUST
  NOT downgrade End-to-end to Vibe.
- The mode instruction MUST be appended to every persona in the session preset and written
  as `rhobuilder-mode/SKILL.md`. The shared-catalog fallback may guarantee only the skill;
  it MUST report that limitation.
- The Studio MUST present the three modes as the primary top-of-panel choice with one
  Start/Rebranch action; agent family and the skill checklist live under **Advanced**.
  Family/profile divergences from the mode defaults MUST be visible and resettable.
- A mode change after the first turn MUST use the Rebranch flow; it is not a hot swap.
- SysDev/End-to-end MUST be able to bring the devnet up mid-session via
  `devnet.py up --execute --consent local-devnet` (or the consent-gated studio action),
  which recreates stopped containers while preserving volumes and never deploys/signs.
- The CLI-facing flag is `--work-mode`; the launcher’s existing `mode` remains the
  web/headless lane.

The UX findings and dispositions behind these rules are recorded in
[UX red-team review](review/ux-red-team.md).

## Security boundaries

| Surface | May write | Must not write |
|---|---|---|
| Launcher | `.dsh/patches/*.yml`, `.dsh/skills`, `.dsh/studio/...`, `$DSH_HOME/skills`, the workspace store | Arbitrary workspace files; keys in logs |
| Studio host | One validated `design.json`; contained `.dsh/studio/...` skill roots and `preferences.json`; the in-memory preset registry; the wallet password in memory only; fixed `wallet`/`deploy execute` CLI calls; the explicit user-initiated deployer V3 export described below | Plaintext keys, ops-key material, credential values in responses, or keystore ciphertext outside the explicit export; arbitrary paths; another session's root |
| Browser | DSH settings, credentials, prompts, commands and wallet setup through the supported APIs | Keys or passwords in logs, storage, URLs or design files |
| Wallet CLI | The encrypted `.ops/wallet/wallet.json` and its public address | A plaintext key on disk; a key in stdout, logs or argv |
| Plugin / MCP | Read and plan CLI calls | Signing, funding, applying a scaffold without confirmation |

Every studio route MUST pass DSH's connection admission fence. <!-- spec:IF-SKILL-ROOT --> A token-scoped skill root
MUST be validated against the same containment rules as the design save: no absolute
paths, no `..`, no symlink escape, and no writes outside the named root.

The `/docs` route MUST also pass admission. It MUST answer GET/HEAD only, redirect `/docs`
to `/docs/`, reject NUL/backslash/`..` paths and symlink escapes against `docsRoot`, and
return a build hint when `docs/book/index.html` is missing. The launcher SHOULD build the
book at web launch when mdBook is available and MAY be skipped with `--no-docs-build`; the
release tarball MUST ship `docs/book`.

The studio MUST NOT return private keys, wallet passwords, environment values, provider
credentials or ops-key material. It MAY return the public deployer REV address and balance.
The existing `sanitize()` strip remains in force; the stronger control is that the host
never decrypts the wallet and never holds a provider key.

**The keystore export exception.** The blanket ban on returning keystore ciphertext was a
placeholder against ad-hoc workarounds, not a permanent shape for the backup feature. The
studio MAY answer an explicit, user-initiated `POST /wallet/export-keystore` with a standard
single-key Web3 v3 keystore for the **deployer key only**, encrypted with the wallet
password. The route MUST require an unlocked session, MUST use `cache-control: no-store`,
MUST NOT log the document, MUST NOT persist it after the response, and MUST NOT include it
in `/wallet` or any other response. The CLI decrypts in its own process and re-encrypts; the
host never sees the plaintext key.

## Data shapes

Launcher configuration:

```toml
[studio]
default_family = "team"
default_skill_profile = "core"
default_work_mode = "end-to-end"

[modes.vibe]
label = "Vibe coding"
family = "solo"
skill_profile = "vibe"
requires = ["node", "dsh", "rhobuilder", "plugin", "ui", "skills", "python", "registry", "templates"]

[modes.sysdev]
label = "Rholo SysDev"
family = "pair"
skill_profile = "sysdev"
requires = ["...core...", "lean", "lake", "docker", "devnet"]

[modes.end-to-end]
label = "End-to-end"
family = "team"
skill_profile = "core"
requires = ["...same full stack as sysdev..."]

[studio.families.team]
label = "Planner team"
root = "planner"
max_depth = 2
max_tasks = 64

[studio.families.pair]
label = "Pair (architect + reviewer)"
root = "architect"
children = ["reviewer"]
max_depth = 1
max_tasks = 8

[studio.families.solo]
label = "Solo architect"
root = "architect"
max_depth = 0
max_tasks = 0
```

Studio routes, all under `/rhobuilder/api/studio`:

| Method | Path | Envelope |
|---|---|---|
| GET | `/catalog` | `rhobuilder.studio-catalog/v1` — providers, skills, packs, families, modes, defaults, lastMode, capabilities |
| GET | `/providers` | `rhobuilder.studio-providers/v1` — declarations only |
| GET | `/status` | `rhobuilder.studio-status/v1` — capability probe |
| POST | `/preset` | `rhobuilder.studio-preset/v1` — `{token, mode, requestedMode, selectable, degraded, warnings, missing, hint, agentPreset, skillRoot}`; known modes always start; unknown modes `400` |
| POST | `/skills` | `rhobuilder.studio-skills/v1` — `{token, skills, applies: "next-turn"}` |
| POST | `/bind` | `rhobuilder.studio-bind/v1` — `{token, sessionId}` |
| POST | `/devnet` | `{action: "up", confirm: true}` — consent-gated `devnet.py up`; fixed argv, no client flags/paths, preserves volumes |
| DELETE | `/preset?token=…` | `rhobuilder.studio-preset/v1` — cleanup result |

The session routes are not under `/studio`:

| Method | Path | Envelope |
|---|---|---|
| GET | `/rhobuilder/api/health` | `rhobuilder.studio-health/v1` — `{ok, signedIn, hosted, publicUrl, accountUrl, idleMinutes}`; 401 JSON `{code: "signed-out"}`; 403 keeps the origin fence |
| POST | `/rhobuilder/api/session/sign-out` | clears every `dsh-auth-*` cookie on the request; explicit `Accept: application/json` -> `200 rhobuilder.session/v1` `{ok, signedOut, ...sessionInfo}`; otherwise `303 Location: /rhobuilder/signed-out`; a 401 admission still reaches it, a 403 does not |

`/health` and `/session/sign-out` parse before the generic admission rejection: health needs
a structured signed-out answer, and sign-out must work when the cookie is already invalid.
JSON is returned only for an explicit `application/json` accept (`*/*` and form posts keep
the 303), every response carries `vary: accept`, and the JSON body contains only public
lifecycle facts.
The 403 Host/Origin fence still applies. `GET /rhobuilder/signed-out` is a public, static
landing page with no secret and no admission requirement, so the redirect lands cleanly.

Tokens MUST match `^[a-z0-9][a-z0-9-]{0,63}$`.

Wallet routes, all under `/rhobuilder/api/wallet`, pass the same admission fence:

| Method | Path | Envelope |
|---|---|---|
| GET | `/` | `rhobuilder.wallet/v1` — public state, networks, optional balance; never a password or key |
| POST | `/create` | `{password}` → public address; fixed `wallet create` argv |
| POST | `/import` | `{password, keystore?|privateKey?}` → public address; the key is passed on stdin, never echoed |
| POST | `/import-incoming` | `{password}` → imports the sign-in wallet handoff only when its address matches this tenant |
| POST | `/unlock` | `{password}` → public address; the password stays in host memory |
| POST | `/lock` | clears the in-memory password |
| POST | `/connect` | `{ethAddress}` → `rhobuilder.wallet-connect/v1`: the derived REV address, read-only; no key |
| GET | `/balance` | `?network&address` → `rhobuilder.wallet-balance/v1`: public balance for any REV address |
| POST | `/fund-address` | `{network, address, confirm:true}` → testnet faucet for a read-only address; no password |
| POST | `/export-keystore` | `{}` → `rhobuilder.wallet-keystore/v1` with the deployer V3 ciphertext; unlocked session only; `no-store` |
| POST | `/fund` | `{network, confirm:true}` — testnet faucet or devnet validator; fixed argv |
| POST | `/deploy-plan` | `{project, network}` → read-only plan and confirmation token; project must be inside the workspace |
| POST | `/deploy` | `{project, network, confirm:true}` — executes the stored plan with `deploy execute --wallet`; fixed argv |

## Status vocabulary

| Term | Meaning |
|---|---|
| `implemented` | The code path exists and its tests pass. |
| `scaffold` | Generated structure only; not finished. |
| `owed` | Known missing work, recorded honestly. |
| `not_run` | The check could not run; never treated as a pass. |
| `refused` | A gate or containment rule rejected the action. |
| `proved-model` | A shallow Lean model exists; not a Rholang refinement. |
| `draft` | A design saved but not yet validated. |
| `gated` | A live network path that needs explicit approval. |

The canonical project status table remains in [the rhobuilder index](index.md#status).

## Acceptance criteria

| Id | Criterion | Proof |
|---|---|---|
| AC1 | No-argument launch reaches the studio. | Launcher test + manual step 1. |
| AC2 | No-key launch shows SetupGate and blocks the composer. | Client test + manual step 1. |
| AC3 | Saving a provider stores the endpoint and key and unblocks the composer. | Host/client tests + manual step 2. |
| AC4 | Provider endpoints are preloaded and no host response contains a secret. | Host test. |
| AC5 | A session can select team, pair or solo and a skill pack. | Client test + manual step 3. |
| AC6 | Model and reasoning change mid-session. | Manual step 4. |
| AC7 | A skill toggle applies from the next turn. | Host test + manual step 5. |
| AC8 | Permission can switch to read-only and refuses a write. | Manual step 6. |
| AC9 | A family change offers a rebranch and leaves the old session intact. | Client test + manual step 7. |
| AC10 | The planner hierarchy delegates two levels and refuses a third. | Launcher test. |
| AC11 | The full catalog is selectable; curated is the default. | Catalog test. |
| AC12 | Unknown skill names and escaping roots are refused with `400`. | Host test. |
| AC13 | Relaunch with the same `DSH_HOME` preserves provider, model and workspace. | Manual step 8. |
| AC14 | `--check --json`, `--print-config web` and `--dry-run` still work. | Launcher test. |
| AC15 | `make check` and `make docs-check` pass. | CI. |
| AC16 | A provider key can be replaced after first run from Studio and Rhobuilder settings. | Client test + manual step 10. |
| AC17 | A `QUOTA` failure shows provider billing and a replace-key action; `ACCOUNT_QUOTA` still uses DSH. | Client test + manual step 11. |
| AC18 | Readiness rows are actionable and Re-check bypasses the host cache. | Client/host tests + manual step 12. |
| AC19 | The home precedence is `--dsh-home` > `DSH_HOME` > `~/.dsh`; a legacy key is reported, never copied. | Launcher test. |
| AC20 | A Node below the DSH `engines.node` floor is `setup` and launches with a warning, not a silent pass. | Launcher test. |
| AC21 | All modes are selectable; Vibe, SysDev and End-to-end start without Lean/Docker/devnet and `--check` exits 0 with warnings. | Launcher/client tests. |
| AC22 | `--check --work-mode sysdev` names Lean/lake/Docker/devnet as warnings and exits 0; the UI shows warnings, never a lock. | Launcher/client tests. |
| AC23 | `/studio/preset` accepts SysDev with warnings and writes the selected mode and skill root; only unknown modes return `400`. | Host test. |
| AC24 | End-to-end with prerequisites missing stays End-to-end and returns `{mode, requestedMode, degraded, warnings, missing, hint}`; no Vibe downgrade. | Host/client tests. |
| AC25 | Mode instructions are injected into every persona and `rhobuilder-mode/SKILL.md`; Vibe text carries the exact banner. | Host/launcher tests. |
| AC26 | Vibe scaffolds set `demo:true`, banner every supported code file, `demo-check` fails unlabelled files, and deploy refuses with `DemoProject`/5. | Rust/CLI/scaffold tests. |
| AC27 | `/docs` redirects, serves index/assets, supports HEAD, blocks traversal/symlink escapes and shows a fallback when unbuilt. | Host test. |
| AC28 | Docs build at launch when mdBook is available, ship in the tarball, and open in a new tab from the UI. | Package/launcher/client tests. |
| AC29 | The last requested mode is remembered and selected exactly, with warnings; no silent Vibe fallback. | Host/client tests. |
| AC30 | The footer status button, More-menu rows and wide-only New Session chip register additively; the brand, panel rows and Settings section are unchanged. | Client test. |
| AC31 | `sidebar.toggle.badge` and `settings.launcher.notifications` are not claimed; DSH's update/connection badge and account notifications are not shadowed. | Client test. |
| AC32 | Loading or an errored readiness/catalog/summary fetch never renders `Ready`; the token hint is in the detail and stale values are not presented as current. | Client test. |
| AC33 | More-menu rows use `role="menuitem"`; Docs opens in a new tab with `noopener noreferrer`. | Client test. |
| AC34 | New sidebar surfaces use only `--dsw-alias-*` theme tokens and remain usable in the 56px collapsed rail. | Client test + manual check. |
| AC35 | The studio shows one selected mode across the sidebar, Studio mode cards and readiness; prerequisites are warnings, never “optional” against a hidden mode. | Client test. |
| AC36 | A stopped, missing or broken devnet is recoverable from the UI/agent path; `devnet.py up` detects the empty/read-only `/genesis` mount, recreates containers, preserves volumes and never passes `--fresh` automatically. | Devnet/host tests. |
| AC37 | A mode change after the first turn offers Rebranch, not a blank session; the primary Start/Rebranch action lives in the mode card. | Client test + manual check. |
| AC38 | A saved design can be reloaded into the composer or offered “Plan scaffold (no writes)” against the saved path after a browser reload, and escaping paths are refused. | Host/client tests. |
| AC39 | The skill-pack term is consistent in the UI, docs and API alias; always-included procedures appear in the skill count. | Client test + docs check. |
| AC40 | The UX red-team report is published, linked from the README and studio spec, and its fixes map to code/tests. | Docs check. |
| AC41 | A hosted launch uses one user, one process and one `DSH_HOME`; `--hosted` requires explicit `--dsh-home` and `--workspace`. | Launcher tests. |
| AC42 | `--hosted` removes every declared provider key ref from the child environment and never inspects another user's home; interactive provider keys are memory-only and not stored on disk or in browser storage. | Launcher/host/browser tests + hosted check JSON. |
| AC43 | `--host`, `--public-url`, `--trusted-host`, `--tls-cert` and `--tls-key` are forwarded to DSH, and a wildcard bind is refused with a clear error. | Launcher tests. |
| AC44 | The hosting guide, systemd template, nginx example and launch-token wrapper document the proxy `Host`/`--trusted-host` requirement and the one-account-per-user rule. | Docs check + deploy files. |
| AC45 | The startup dialog requests the provider API key and, when no wallet exists, the deploy wallet together; a wallet-less start shows the wallet section and a readiness warning. A configured-but-locked wallet does not open the dialog and never blocks the composer; readiness offers **Unlock wallet**. | Client tests + manual step 1. |
| AC46 | Creating or importing a wallet writes only an encrypted V3-style keystore (mode 0600) and a public address; no plaintext secret is written. | Rust tests + manual check. |
| AC47 | The wallet password is never logged, returned in a response, placed in a URL or persisted; lock clears it. | Host tests + manual check. |
| AC48 | Address and REV balance are available per network for the deploy wallet and for a read-only connected address; the testnet faucet is one click with a bounded `requesting → accepted → waiting → funded` status; devnet funding uses the validator; mainnet shows the profile refusal. | CLI/host/client tests + manual step 3. |
| AC49 | A deploy requires a read-only plan and a separate confirmation; the host uses its stored plan token and fixed `deploy execute --wallet` argv. | Host test + manual step 3. |
| AC50 | The host never decrypts the wallet; the CLI owns signing and the live gate. | Code review + host tests. |
| AC51 | Imported RWallet/MetaMask v3 keystores and raw private keys are supported; unsupported KDFs/ciphers are refused. | Rust tests. |
| AC52 | The wallet guide, security model, notices and command reference describe the local encrypted wallet and the one-user-per-process rule. | Docs check. |
| AC53 | The design interview starts with plain-language questions before any gate or registry verdict; reuse is presented as a composition map, and the studio starter is idea-neutral. | Client test + manual studio check. |
| AC54 | A tab that wakes from sleep, restores from bfcache or loses its connection probes health, forces at most one reconnect, and blocks the composer until the outcome is known. | Client test + manual hidden-tab check. |
| AC55 | Reconnecting, offline, unreachable and refused states are slim banners with Try again/Reload; signed-out and asleep states are centered dialogs with a primary **Sign in again** and no dead-end Reload. No raw transport error is presented as a rhobuilder state. | Client test. |
| AC56 | Sign out clears only the requesting browser's `dsh-auth-*` cookie and shows the signed-out dialog in place; the JSON form of the route returns `rhobuilder.session/v1`, the form/no-JS form keeps the 303 page, other browsers stay signed in, and the launch token is never rotated or stopped. | Host/client tests + manual sign-out check. |
| AC57 | Hosted idle copy says the tenant stops after about N minutes without a live studio connection, omits N when unknown, and never promises a countdown or a push warning. | Client/launcher tests + docs check. |
| AC58 | A local **Sign in again** accepts only a same-origin http(s) link with one non-empty `token`, masks the input, preflights it so a stale token fails in place, and never stores, logs or echoes the link. A hosted studio links to its account page instead. | Client test + manual paste check. |
| AC59 | The startup dialog treats the provider key and the crypto wallet as independent paths; a provider-declarations failure renders its own error/Retry and still renders the wallet card, and the default timeout no longer throws `Illegal invocation` in a browser. | Client/host tests + manual launch check. |
| AC60 | MetaMask/Brave connect is read-only: it calls `eth_requestAccounts`, derives the REV address, reads the balance and requests the faucet, and never calls a signing, transaction or chain-switching method. | Client/template tests + code review. |
| AC61 | A generated test wallet requests/saves a V3 ciphertext backup before funding (the File System Access save is verified; the anchor fallback is reported as a download request), polls the balance to `funded` (a deploy id is not proof), and its export is the only keystore response (unlocked session, `no-store`, never in general wallet state). | Host/client/Rust tests + manual check. |
| AC62 | `access/intent.json` is the single source of truth for capabilities, transitions, invariants, the network matrix and agent rules. Every route, wallet endpoint and plugin/MCP tool is declared; every claim is bound to exactly one named test by an adjacent `@access` tag; the rendered `docs/src/access-model.md` is current; a zero count fails. | `make access-intent-check` + checker tests. | <!-- spec:IF-ROUTE-SURFACE -->
| AC63 | The network matrix is executable: devnet allows local validator funding and deploy, testnet reads and address-only faucet need no deploy key while its deploy is gated, and mainnet is refused before HTTP. An unreachable node is `not_run` exit 2, never a pass. | CLI/UI/network-harness tests. |
| AC64 | The agent boundary is machine-checked: generated `AGENTS.md` carries the read-only and no-signing rules, the plugin/MCP surfaces expose no wallet, funding, signing or execute tool, and template sources contain no signing/transaction RPC outside the read-only allowlist. | Agent-rule checker tests. |
| AC65 | Public mode has its own deployment command (`deploy-public.sh`), OAuth sign-in at one origin, and one isolated DSH instance per authenticated user with its own DSH home, workspace, wallet and provider key. No server-wide provider key and no shared DSH process are used. | Public-hosting tests + manual VPS check. |
| AC66 | The public control plane enforces Host/Origin, OAuth state and PKCE, verified-identity automatic account creation and subject binding, signed session cookies, per-user routing with no cross-user access, server-side DSH cookie injection, single re-auth on upstream 401, WebSocket admission, idle stop/max-active, and 0600 secret validation. | Public-hosting tests bound in the access intent. |
| AC67 | `local`, `private-hosted` and `public` environments are reported by the launcher and studio API and documented with the launch script, auth, key location, isolation and hosting shape that suits each. | Launcher/host/client tests + docs check. |
| AC68 | Public server-owner admin rights are derived only from `adminEmails` or `adminSubjects` in the public config; `/admin` and `/rhobuilder/api/admin/*` require an active admin session and matching Origin, expose moderation (list/disable/enable/remove with session revocation) and a persisted runtime launch-setting override with immediate effect and reset to the config default, and refuse self-disable/self-remove. The `startingInterstitial` config option can disable the post-login interstitial. | Public-hosting tests bound in the access and state intent. |
| AC69 | The public feedback form works without a session: each message needs a solved proof of work, is bounded and rate-limited, and is stored in the account database. Only server-owner admins can read, mark or delete messages at `/admin`, and an admin with unread messages is told at sign-in. No email is sent and no mail credential is stored. | Public-hosting tests bound in the access and state intent. |

## Compatibility and evolution

The studio targets DSH `0.2.2-rc.5`, pinned in `agents/deepseek/harness.toml`. It MUST
report a Node below the DSH package's `engines.node` floor (`>=24.9.0` for 0.2.2-rc.5) as
a `setup` item with an upgrade hint, and MUST warn at launch; older Node may start DSH but
is unsupported. It MUST probe the runtime before using `agentPresets.register`,
`sessions.create` or `remote.skills.list`, and MUST fall back to the launcher-mounted
family presets when a capability is unavailable. A fallback MUST be visible in the Studio
status, not silent.

Provider and family data are configuration, not code. Adding a provider or a family MUST
require only a `harness.toml` edit plus its prompt or model data. Adding a skill MUST
require only a `skills.toml` entry, its `SKILL.md`, and the existing export check.

## Manual verification run-book

Use a scratch `DSH_HOME` and test keys; never a funded key.

```sh
export DSH_HOME=/tmp/rb-studio-check
rm -rf "$DSH_HOME"
unset DEEPSEEK_API_KEY OPENAI_API_KEY ANTHROPIC_API_KEY MOONSHOT_API_KEY MINIMAX_API_KEY

# 1. One-command, no-key launch
./launch-local.sh --dsh-home "$DSH_HOME" --no-open

# 2. Connect a provider; expect the endpoint prefilled and the composer unblocked.
# 3. Start a team session with the core pack.
# 4. Change the model; the next response uses it.
# 5. Toggle a skill off and on; the catalog changes from the next turn.
# 6. Switch to read-only; a write is refused. Switch back and retry.
# 7. Rebranch to pair; the new session carries the brief; the old session remains.
# 8. Relaunch with the same DSH_HOME; provider, model and workspace persist.
# 9. Automation:
./launch-local.sh --check --json
./launch-local.sh --headless --provider deepseek --model deepseek-flash \
  --dsh-home "$DSH_HOME" "Probe the devnet and summarize readiness"

# 10. Studio -> Providers shows the stored key; Connect or replace key reopens the dialog;
#     a blank key keeps the old one.
# 11. Simulate a QUOTA failure; the rhobuilder notice links billing and offers key replacement.
# 12. Dashboard -> Readiness: Re-check bypasses the 20s cache; Show fix reveals the hint;
#     the api-key row opens provider setup. Both panels link to each other.
# 13. First launch with the old checkout-local .dsh-home: the launcher names the legacy
#     home and the migration choice; --dsh-home wins over an ambient DSH_HOME.
```

Steps that require a live model are `not_run` until they are actually executed. A green
`--check` or a mounted overlay is not evidence that a model answered.
