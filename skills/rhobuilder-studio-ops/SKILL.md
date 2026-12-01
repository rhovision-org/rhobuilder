---
name: rhobuilder-studio-ops
description: Operate the rhobuilder studio: launch, provider setup, session console, skill packs, permission modes, rebranch and safe troubleshooting without touching keys.
---

# Operating the rhobuilder studio

The studio is the UI-first path through the build loop. It is a DSH web profile with the
rhobuilder plugin, the studio host and the read-only MCP server. A user launches once and
chooses the model, permission, agent family and skills per session.

## Launch

```sh
./launch-rhobuilder.sh                  # packaged install
python3 tools/launch_dsh.py             # source checkout
```

No mode argument is required. The launcher pins the checkout as the DSH workspace and
exports the skill catalog. Automation uses `--check --json`, `--print-config`,
`--dry-run` and `--headless --provider <slug> --model <id> "…"`; these are not the normal
start path.

## Provider setup

On first start, if no model route can serve a request, the studio opens the provider
dialog. Choose a provider; its endpoint is prefilled. Paste the key; it goes to the DSH
credential store, never to the repository, a design file, the URL or a log. A key already
stored may be left blank. `Settings → Models` changes it later.

The studio API returns provider declarations only: label, route, endpoint, model list and
the credential ref name. It never returns a key or an environment value.

## Session console

| Control | Applies |
|---|---|
| Provider + model | immediately; the next turn uses it |
| Reasoning effort | immediately |
| Permission (`read-only`, `workspace-write`) | immediately through `/permission` |
| Skills | from the next turn; the skill root is watched |
| Agent family | before the first turn, or through a continuity rebranch |
| Workspace | a new session |

The default family is `team`: planner → contracts/proof/delivery leads → per-skill
specialists → reviewer. `pair` (architect + reviewer) and `solo` are lighter options.

## Rebranch

DSH refuses a preset swap after a session's first turn. The studio offers **Rebranch**
instead: it opens a new session in the same workspace, with the chosen family and skills,
and sends an editable continuity brief as the first message. The old session stays
intact. This is not a hot swap; say so.

## Skills

The catalog is in `skills.toml`; packs are named subsets. The studio exports only the
active set to a token-scoped root. `rhobuilder-build` is always included. A toggle applies
from the next turn. If the runtime cannot register a scoped preset, the studio falls back
to a shared family root and warns that concurrent sessions share the catalog.

## Troubleshooting

- **No model**: check `Settings → Models`, the provider dialog, and that the key is stored.
  `python3 tools/launch_dsh.py --check --json` reports `providers` and `api-key`.
- **Composer blocked**: the model catalog has no routable group; connect a provider.
- **Skill missing**: confirm the name is in `skills.toml`, re-apply the pack, and start a
  turn; the catalog is not retroactive.
- **Permission refused**: `read-only` blocks writes; switch to `workspace-write` and retry.
- **Wrong family**: use Rebranch; do not try to edit a live preset.

Never ask the user to paste a key into chat. Never print, copy or commit a key. Never
claim a live model answered when the session was `not_run`.
