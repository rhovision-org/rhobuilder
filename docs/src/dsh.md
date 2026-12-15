# DeepSeek Harness

DSH is MIT, a 0.2 developer preview, Node/Cordis based. `rhobuilder` targets the 0.2 line
and keeps every DSH-specific value in `agents/deepseek/harness.toml` and
`tools/launch_dsh.py`, which `./launch-local.sh` invokes. The normative studio contract is
[Studio contract](studio-spec.md).

## What the launcher does

1. pins the checkout (or `--workspace`) as the DSH workspace;
2. exports the active skill pack to `.dsh/skills/` and the session roots;
3. builds `docs/book` when mdBook is available and the book is missing/stale;
4. writes the overlay to `.dsh/patches/rhobuilder-<mode>.yml`;
5. starts the shipped `web` profile with `--patch`.

```sh
./launch-local.sh                    # the studio
./launch-local.sh --check --json     # read-only checks
./launch-local.sh --print-config     # overlay only
./launch-local.sh --dry-run          # overlay and argv; writes nothing
./launch-local.sh --no-docs-build    # skip the mdBook build
./launch-local.sh --work-mode vibe   # default mode for this launch
```

`--check`, `--print-config` and `--dry-run` are read-only. The web launch mounts the
studio, the native plugin and the read-only MCP server. Headless is an automation lane:

```sh
./launch-local.sh --headless --provider deepseek --model deepseek-flash \
  "Design a bookable service"
```

A headless run needs `--provider` and a key. A web launch starts without one so the setup
dialog can collect it.

## The plugin

`agents/deepseek/plugin/index.js` registers seven tools over `rhobuilder --json`:

- `rhobuilder_registry` — list/get/graph/verify/drift primitives.
- `rhobuilder_design` — validate or report a design.
- `rhobuilder_scaffold` — plan (default) or apply a skeleton.
- `rhobuilder_check` — static/formal/full project gates via its Makefile.
- `rhobuilder_status` — read-only project status and badges.
- `rhobuilder_plan` — read-only deploy plan.
- `rhobuilder_chain` — probe/status/deploy-status, read-only.

`bridge.js` maps every tool to a real CLI subcommand. `registry verify` is read-only by
construction; the obsolete `--read-only` flag is gone. `chain explore` is not exposed: the
node’s exploratory deploy cannot see the native registry, so the CLI uses a signed
`chain call` only for local suites, never for DSH.

The plugin imports nothing from `@deepseek-ai/*`; it mounts by absolute path with no
`node_modules`. Its `spawn` is trusted host code, so the surface is narrow and never exposes
a signed deploy.

The browser half (`agents/deepseek/ui/client.js`) uses three additive sidebar seats:
`sidebar.panellist.actions` for the More-menu rows, `sidebar.footer.action` for the
readiness button and `sidebar.session.action` for the wide-sidebar mode chip. It
deliberately does not claim `sidebar.toggle.badge` or `settings.launcher.notifications`:
both are single-occupant seats, so registering would shadow DSH's update/connection badge
and account notifications. See [Studio tour](ui.md#sidebar-shortcuts).

## Skills and presets

`skills.toml` is the catalog and the pack source. Packs (`core`, `formal`, `review`,
`vibe`, `sysdev`, `full`) are named active sets; only the selected set is exported, so the
catalog can grow without spending prompt space on every skill. `core` is the default and
includes the build procedure and agent coordination. `rhobuilder-build` and the generated
`rhobuilder-mode` skill are always exported with a session. Critical platform rules stay
inline in each `SKILL.md`; DSH does not auto-read `references/`.

## Work modes

`[modes.*]` in `harness.toml` declares Vibe coding, Rholo SysDev and End-to-end. The
launcher passes the mode metadata and readiness to the UI; `POST /studio/preset` accepts
every known mode server-side. Missing Lean/lake, Docker or devnet is a warning: End-to-end
and SysDev start normally, return `degraded`, `warnings`, `missing` and `hint`, and keep
dependent checks `not_run`. Nothing is refused or downgraded for a runtime tool. The mode
instruction is appended to every persona in the session preset and written as
`rhobuilder-mode/SKILL.md`; the fallback shared-catalog path can guarantee only the skill.
The last requested mode is stored in `<workspace>/.dsh/studio/preferences.json`.

The web overlay mounts every agent family so the studio can select one per session:

- `team` — planner → contracts/proof/delivery leads → one specialist per catalog skill →
  reviewer. Delegation is two deep; the task pool is bounded by
  `[hierarchy].max_active_subagents`.
- `pair` — architect → reviewer, one level.
- `solo` — the base architect persona, no delegation.

A session preset is chosen before the first turn. DSH refuses a preset swap after that; the
studio offers a continuity **Rebranch** (new session, same workspace, editable brief)
instead. A session-scoped preset may use a token-scoped skill root; if the runtime cannot
register it, the studio falls back to a shared family root and says so.

## Providers

`[providers.*]` declares the label, route, endpoint, credential ref, default model, model
list and billing/docs URLs for DeepSeek, OpenAI, Anthropic, Kimi, MiniMax and a custom
gateway. A web launch leaves the provider rows unconfigured so the setup dialog and
`Settings → Models` own the user settings layer. The studio API returns declarations only;
the key is written through the DSH credential seam and never logged or returned. By default
DSH stores it in `~/.dsh/.credentials.yaml`; browser mode keeps it in browser `localStorage`
and host memory only (see [Hosting](hosting.md#browser-stored-provider-keys)). See
[Studio tour](ui.md).

The manual is served at `/docs` by a fenced `kind: 'prefix'` handler, with traversal and
symlink containment and a build fallback. The same provider dialog is always reachable
from **Studio → Providers**, readiness and **Rhobuilder settings**. The plugin registers a
`shell.quota-notice` entry that claims only
DSH's `QUOTA` code (API-key provider quota) and leaves `ACCOUNT_QUOTA` to DSH's account UI.
The notice links the provider's billing/usage declaration and offers key replacement. DSH's
**More**, **Feedback**, **credits** and **Open configuration file** are stock chrome, not
rhobuilder; the project does not fork DSH to move them. With the default `~/.dsh` home,
credentials and the exported skills root are shared with other DSH sessions in that home.

## Runtime and permissions

The pinned DSH `0.2.2-rc.5` declares `engines.node >=24.9.0`; the launcher reports an older
Node as a `setup` item and warns at launch, but may still start it unsupported. DSH
`0.2.3-alpha.2` declares `^24.22.3` or `>=26.13.1`.

The launcher sets `DSH_PERMISSION_MODE=workspace-write`, one authoritative `DSH_HOME`
(`--dsh-home` > `DSH_HOME` > `~/.dsh`), and never uses `danger-full-access` or
`sdk-minimal`. The session console can switch a session between
`workspace-write` and `read-only`; it does not offer full access. There is no DSH plugin
marketplace; install by cloning the repo and launching from it, or mount the
dependency-free plugin by absolute path in your own overlay. A Claude Code `SKILL.md`
export is secondary portability only.

## Read next

- [Studio contract](studio-spec.md) — the normative launch, session and skill model.
- [Studio tour](ui.md) — what the web launch shows.
- [Install](install.md) — Node/DSH versions and the release tarball.
- [MCP server](mcp.md) — the optional read-only/plan lane.
