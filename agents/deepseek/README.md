# DeepSeek Harness package

The DSH side of rhobuilder: a dependency-free plugin, the curated skill catalog, three
role presets and a launcher that renders a mode-specific overlay for the shipped `web` or
`headless` profile.

## Run

```sh
python3 tools/launch_dsh.py --check --json
python3 tools/launch_dsh.py --check --work-mode sysdev --json
python3 tools/launch_dsh.py --print-config headless
python3 tools/launch_dsh.py web
python3 tools/launch_dsh.py --work-mode vibe
python3 tools/launch_dsh.py headless "Design a bookable service"
```

`--check` and `--print-config` are read-only. A launch exports skills to `.dsh/skills/`,
builds `docs/book` when mdBook is available, writes
`.dsh/patches/rhobuilder-<mode>.yml`, and starts DSH with `--patch`. `--work-mode` sets the
default session mode; `--no-docs-build` skips the mdBook build.

## Plugin

`plugin/index.js` imports nothing from `@deepseek-ai/*`; DSH mounts it by absolute path.
It registers seven tools over `rhobuilder --json`:

- `rhobuilder_registry` — list/get/graph/verify/drift.
- `rhobuilder_design` — validate/report a design.
- `rhobuilder_scaffold` — plan (default) or apply.
- `rhobuilder_check` — static/formal/full gates.
- `rhobuilder_status` — read-only project status.
- `rhobuilder_plan` — read-only deploy plan.
- `rhobuilder_chain` — probe/status/deploy-status.

`plugin/bridge.js` is pure Node: argv, stdin/stdout JSON, timeout, abort and a typed error
envelope with per-kind prose. The plugin's `spawn` is trusted host code; the surface stays
narrow and never exposes signed deploys.

`ui/` is a second absolute-path package for the web profile. It brands the shell and adds
the Rhobuilder dashboard; its server half serves `/rhobuilder/api/*` behind DSH's
browser-token fence. The composer validates in memory and may save a validated
`design.json`; all other routes are read-only. It also serves the built mdBook at `/docs`
(admission-fenced, traversal-checked, with a build fallback). See `docs/src/ui.md`.

## Skills and presets

`skills.toml` is the catalog source; the launcher exports `.dsh/skills/<name>/SKILL.md`.
The catalog is capped at 12 entries including the `/rhobuilder-build` procedure. Packs are
`core`, `formal`, `review`, `vibe`, `sysdev` and `full`. Critical rules stay inline in
`SKILL.md`; DSH does not auto-read `references/`.

The base `rhobuilder` persona is applied by default without Agent Teams. `--preset team`
enables the planner/leads/specialists hierarchy; `--preset pair` and `--preset solo` are
the smaller rosters. Web overwrites `agent-preset-registry`; headless inserts it.

Work modes set the default family, a required skill floor and a mode instruction that is
appended to every persona and written as `rhobuilder-mode/SKILL.md`. Vibe requires the
`DEMO CODE` banner and deploy refuses a demo project; SysDev requires Lean/lake, Docker and
a healthy devnet and never silently downgrades. The last requested mode is stored in
`<workspace>/.dsh/studio/preferences.json` (mode only).

## Versions and permissions

Tested on DSH `0.2.2-rc.5`, whose package declares `engines.node >=24.9.0`; use Node 24.9+.
`0.2.3-alpha.2` declares `^24.22.3` or `>=26.13.1`. The launcher reports a Node below the
engine floor as `setup` and warns at launch, but does not hard-stop an older Node that can
still start DSH. It sets `DSH_PERMISSION_MODE=workspace-write` and one authoritative
`DSH_HOME` (`--dsh-home` > `DSH_HOME` > `~/.dsh`), and never uses `danger-full-access` or
`sdk-minimal`.

## MCP

`--with-mcp` mounts `mcp/server.mjs` through `@deepseek-ai/dsh-mcp-client`. It is
read-only/plan-only and supports both the 2025-11-25 and 2026-07-28 lanes. The native
plugin is the primary surface.

There is no DSH plugin marketplace; install by cloning the repo and launching from it, or
mount the plugin by absolute path in your own overlay.
