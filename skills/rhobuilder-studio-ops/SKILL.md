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
exports the skill catalog; it builds the mdBook at `docs/book` when available. Automation
uses `--check --json`, `--check --work-mode vibe|sysdev|end-to-end --json`,
`--print-config`, `--dry-run` and `--headless --provider <slug> --model <id> "…"`; these
are not the normal start path. The **Docs** button opens `/docs` in a new tab.

## Provider setup

On first start, if no model route can serve a request, the studio opens the provider
dialog. Choose a provider; its endpoint is prefilled. Paste the key; it goes to the DSH
credential store, never to the repository, a design file, the URL or a log. A key already
stored may be left blank.

The same dialog is always available from **Studio → Providers**, the readiness card and
**Settings → Rhobuilder settings**. Use it to replace an expired key or switch provider;
stock `Settings → Models` is a fallback. The studio API returns provider declarations,
billing/docs URLs, a home-relative credential-store path and ref names only. It never
returns a key, an environment value or a masked preview.

The launcher uses `--dsh-home`, else `DSH_HOME`, else `~/.dsh`. If a key appears lost,
`--check --json` reports `dshHome`, `dshHomeSource`, `credentialStore`, `storedKeyRefs` and
`legacyKeyHome`; re-enter the key or relaunch with `--dsh-home <old-home>`.

`Request quota exhausted` means the provider account is out of quota or credit, not a
rhobuilder limit. The studio's `QUOTA` notice links the provider's billing page and offers
key replacement. DSH account credits belong to the disabled account route. The bottom-left
More/Feedback, credits and Open configuration file are DSH chrome; do not present them as
rhobuilder features.

## Session console

| Control | Applies |
|---|---|
| Mode | before the first turn, or through a continuity rebranch |
| Provider + model | immediately; the next turn uses it |
| Reasoning effort | immediately |
| Permission (`read-only`, `workspace-write`) | immediately through `/permission` |
| Skills | from the next turn; the skill root is watched; mode-required skills stay enabled |
| Agent family | before the first turn, or through a continuity rebranch |
| Workspace | a new session |

The mode defaults are Vibe → `solo`/`vibe`, Rholo SysDev → `pair`/`sysdev`, and
End-to-end → `team`/`core`. Vibe needs only the core runtime and labels every code file
`DEMO CODE`; SysDev and End-to-end require Lean 4/lake, Docker and a healthy devnet. SysDev
is refused when unavailable; End-to-end visibly downgrades to Vibe. The last requested mode
is remembered per workspace.

The team roster is planner → contracts/proof/delivery leads → per-skill specialists →
reviewer. `pair` (architect + reviewer) and `solo` are lighter options.

## Rebranch

DSH refuses a preset swap after a session's first turn. The studio offers **Rebranch**
instead: it opens a new session in the same workspace, with the chosen family and skills,
and sends an editable continuity brief as the first message. The old session stays
intact. This is not a hot swap; say so.

## Skills

The catalog is in `skills.toml`; packs are `core`, `formal`, `review`, `vibe`, `sysdev`
and `full`. The studio exports only the active set to a token-scoped root.
`rhobuilder-build` and `rhobuilder-mode` are always included. A toggle applies from the
next turn; the mode’s required skills cannot be removed. If the runtime cannot register a
scoped preset, the studio falls back to a shared family root and warns that concurrent
sessions share the catalog; in that path the mode instruction is guaranteed only by
`rhobuilder-mode/SKILL.md`.

## Troubleshooting

- **No model**: check **Studio → Providers**, the provider dialog, and that the key is
  stored. `python3 tools/launch_dsh.py --check --json` reports `providers`, `api-key`,
  `dshHome`, `credentialStore` and ref names.
- **Key appears lost**: a different DSH home is in use; use the reported `legacyKeyHome`
  or re-enter the key in **Studio → Providers**.
- **Quota exhausted**: the provider account is out of credit; use the billing link in the
  notice, then retry or replace the key.
- **Composer blocked**: the model catalog has no routable group; connect a provider.
- **Skill missing**: confirm the name is in `skills.toml`, re-apply the pack, and start a
  turn; the catalog is not retroactive.
- **Permission refused**: `read-only` blocks writes; switch to `workspace-write` and retry.
- **Wrong family or mode**: use Rebranch; do not try to edit a live preset.
- **SysDev locked**: install the named Lean/lake, Docker and devnet prerequisites; Vibe is
  still available. **End-to-end downgraded**: read `missing`/`hint`; the downgrade is
  visible, not a claim that the full flow ran.
- **Demo project refuses deploy**: verify it through SysDev/End-to-end and remove the demo
  marker; do not delete the marker to force a deploy.
- **Docs not built**: `/docs` explains `make docs`; a release tarball ships the book.

Never ask the user to paste a key into chat. Never print, copy or commit a key. Never
claim a live model answered when the session was `not_run`.
