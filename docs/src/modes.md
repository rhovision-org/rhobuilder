# Modes

The studio has three work modes. A mode is a per-session choice: it sets the default agent
family, a required skill floor and the instruction suffix injected into every role of the
session. It is not a launcher lock-in.

| Mode | Purpose | Family | Intended tools | Demo labels |
|---|---|---|---|---|
| **Vibe coding** | Front-end and prototype demos | `solo` | Node, Python, rhobuilder CLI, DSH, registry/templates | Yes |
| **Rholo SysDev** | Formal verification and conceptual design review | `pair` | Vibe tools + Lean 4, lake, Docker and a healthy devnet | No |
| **End-to-end** | Existing all-bases flow: team roster, core skills, full scaffold, formal and devnet checks | `team` | Same full stack as SysDev | No |

All three modes are always selectable. A missing Lean, lake, Docker or devnet is a
warning: the dependent checks report `not_run`, and End-to-end/SysDev bring the devnet up
during the session. The studio shows the modes as three cards at the top of **Studio →
Choose how you work**; agent family and skill pack are under **Advanced**.

`RHOLO_DIR` is recommended for the node parse check; without it, `parse-check` stays
honestly `not_run`.

## Vibe coding

Vibe mode is the minimum path to a demo with demo Rholang. It does not require Lean, lake
or Docker. Every code file the session creates or modifies starts with:

```text
DEMO CODE — vibe prototype; not formally verified; do not deploy.
```

The scaffold marks the project with `"demo": true` and `"workMode": "vibe"` in
`.rhobuilder.json`; `make demo-check` fails if a code file is missing the banner, and
`deploy plan`/`deploy execute` refuse a demo project. Demo code may be shown, but it must
never be described as verified, tested on a devnet or deploy-ready.

## Rholo SysDev

SysDev focuses on the formal Rholang, process and construction-calculus model and on the
soundness of the front-end conceptual design:

- typed, exhaustive `match` statements; do not hide missing arms behind a catch-all;
- process/contract nesting at three levels or fewer;
- reuse of the registered primitive components, with `reuse`/`extend`/`new` recorded
  honestly;
- a componentised backend (root, kernel/admin, terms, resource/payments, capabilities),
  one linear state cell per entity;
- `rhobuilder formal check --strict` and the `formal` check profile.

SysDev is selectable without the full stack. The launcher names every missing tool as a
warning; the session can start and the missing checks stay `not_run`:

```sh
python3 tools/launch_dsh.py --check --work-mode sysdev --json
```

Lean 4 and lake:

```sh
curl https://elan.lean-lang.org/elan-init.sh -sSf | sh -s -- -y
source "$HOME/.elan/env"
elan toolchain install leanprover/lean4:v4.12.0
lean --version && lake --version
```

Docker and the local devnet. A healthy devnet is optional at selection time; SysDev and
End-to-end bring it up during the session:

```sh
docker info
python3 tools/devnet.py status --json
# If the container is stopped but intact:
python3 tools/devnet.py start
# If it is missing or its /genesis mount is broken:
python3 tools/devnet.py up --execute --consent local-devnet
python3 tools/devnet.py wait --json
```

`up` recreates the devnet from an RNodeRust checkout, removes stopped devnet containers,
keeps their volumes, and never deploys, signs or onboards. `--fresh` discards volumes and
is never used automatically.

Optional parse check:

```sh
export RHOLO_DIR=/path/to/rholo-fixed
```

Re-run **Re-check** in the studio, or `--check --work-mode sysdev`, after installing.

## End-to-end

End-to-end is the existing all-bases flow. It uses the team roster, the core skill pack, a
full scaffold and the formal/devnet checks. It prefers the same full stack as SysDev but
starts without it.

If End-to-end is selected and a prerequisite is missing, the session still starts in
End-to-end and the response carries `degraded`, `warnings`, `missing` and `hint`. Devnet
and formal checks stay `not_run` until the tools/devnet are ready; nothing is downgraded to
Vibe. SysDev follows the same rule and is never refused for a missing runtime tool.

## Remembering the mode

The studio stores only the last requested mode in
`<workspace>/.dsh/studio/preferences.json`. No key or prompt is stored there. On the next
launch it selects that mode with its warnings; it never silently switches to Vibe. The
sidebar chip, Studio mode cards and the readiness card all read the same selected mode.

## Why the CLI flag is `--work-mode`

The launcher already uses `mode` for the launch lane (`web`/`headless`). The user-facing
concept is called **Mode**, but the CLI flag is `--work-mode` to keep the two separate:

```sh
python3 tools/launch_dsh.py --check --work-mode vibe
python3 tools/launch_dsh.py --check --work-mode sysdev
python3 tools/launch_dsh.py --check --work-mode end-to-end
python3 tools/launch_dsh.py --work-mode vibe
```
