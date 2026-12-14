# Command reference

The `rhobuilder` binary is the stable JSON surface. The DSH plugin, MCP server, studio and
launcher all call it; they do not reimplement its decisions.

## Global flags

| Flag | Meaning |
|---|---|
| `--json` | Emit one JSON envelope on stdout; human output never enters it. |
| `--registry <path>` | Registry root. Default `registry/` or `RHOBUILDER_REGISTRY`. |
| `--templates <path>` | Scaffold template root. Default `templates/dapp/` or `RHOBUILDER_TEMPLATES`. |

Use `rhobuilder <group> --help` for the authoritative flag list.

## Commands

### `version`

```sh
rhobuilder version --json
```

### `chain`

Read-only except the explicitly gated `call`.

| Command | Key flags | Purpose |
|---|---|---|
| `probe` | `--network` | Identity/capabilities probe; no signing or exploratory deploy. |
| `status` | `--network` | Raw node status. |
| `deploy-status` | `--network`, `--deploy-id` | Read one deploy by id. |
| `call` | `--network`, `--keys`, `--file`/`--term`, `--execute`, `--legacy-signing`, `--allow-live`, `--confirm` | Signed term for local suites; CLI-only. `--legacy-signing` is devnet-only. |

### `wallet`

The local deploy wallet. The file is an encrypted V3-style bundle; wallet commands read the
password from stdin, never argv. `status`, `address` and address-only `balance`/`fund` need
no password.

| Command | Key flags | Purpose |
|---|---|---|
| `create` | `--out`, `--password-stdin`, `--force` | Generate the full ops key set and encrypt it locally. |
| `import` | `--out`, `--stdin`, `--force` | Import an RWallet/MetaMask v3 keystore or a private key (stdin JSON). |
| `status` | `--out` | Public address; no password. |
| `address` | `--eth` | Derive the REV address of a 20-byte Ethereum account; read-only, no key. |
| `unlock` | `--out`, `--password-stdin` | Verify the password for this process (no signing, no persisted unlock). |
| `balance` | `--network`, `--out`, `--password-stdin` or `--address` | Native REV balance for the wallet or any REV address; read-only. |
| `fund` | `--network`, `--address` or `--out --password-stdin`, `--plan`/`--execute`, `--allow-live`, `--confirm` | Testnet faucet by address or from the wallet; devnet validator. The faucet does not need an approved campaign. |
| `export-keystore` | `--out`, `--keystore-out`, `--password-stdin` | Export the deployer key as a standard V3 keystore (ciphertext only; mode 0600 when written). |

`deploy execute` accepts `--wallet <path> --password-stdin` instead of `--keys`; the wallet
is decrypted in-process and the deploy gate is unchanged. See [Wallet and deploys](wallet.md).

### `registry`

| Command | Key flags | Purpose |
|---|---|---|
| `list` | `--network`, `--owner`, `--kind` | List primitives; an unknown filter value is a usage error. |
| `get` | `--id` | Show one primitive. |
| `graph` | `--root`, `--depth` | Show the reuse graph around a vertex. |
| `verify` | `--network` | Probe identity and check catalog claims. |
| `activation` | `--network mainnet` | File-only mainnet activation checklist; names unmet prerequisites; never contacts a node. |
| `drift` | `--source-root`, `--strict` | Compare catalog pins with sibling checkouts; TBD pins or absent checkouts exit 3. |

### `design`

`check`, `validate` (alias) and `report` accept either `--path <design.json>` or
`--stdin`. Validation is in memory; no file is written.

```sh
rhobuilder --json design check --path fixtures/designs/booking.json
rhobuilder --json design check --path fixtures/designs/booking.json --strict
printf '%s' "$(cat design.json)" | rhobuilder --json design validate --stdin
```

A refusal or invalid design exits 2. `--strict` additionally refuses warnings with exit 1
(an override without evidence, or a non-owed component without `leanPredicates`). The
envelope includes `validation`, `reuse`, `owed`, `strict`, `strictFailed`, `writes: false`
and `source`.

### `baseline`

| Command | Key flags | Purpose |
|---|---|---|
| `plan` | `--network`, `--apps` | Read-only plan plus rendered vendored steps. |
| `preflight` | `--network`, `--strict`, `--project`, `--probe` | Testnet pins/roots/SDK/admission/campaign/stage/funding/blockers; no writes. |
| `keygen` | `--network`, `--out`, `--force` | Generate ops keys; secrets are never printed. |
| `fund` | `--network`, `--keys`, `--plan`, `--execute`, `--allow-live`, `--confirm` | Devnet validator transfer or testnet faucet plan. |
| `run` | `--network`, `--keys`, `--dry-run`, `--execute`, `--legacy-signing`, `--allow-live`, `--confirm`, `--apps`, `--op-cache`, `--min-lock-blocks` | Install/adopt the all-five graph. |
| `verify` | `--network`, `--deep`, `--keys`, `--legacy-signing`, `--allow-live`, `--confirm` | Identity/catalog claims; `--deep` signs Root reads and requires finalized success. |

`preflight` is testnet-only. It exits 1 whenever blockers remain; `--strict` is accepted
for compatibility and does not change the outcome. `--probe` adds live identity failures;
`--project` adds the stage gate. The signed single-app and all-five paths additionally
require an approved `registry/campaigns/<network>.json` for the exact identity and window.

### `formal`

| Command | Key flags | Purpose |
|---|---|---|
| `check` | `--project`, `--strict` | Vendor hash, flow obligations, forbidden Lean escapes. |
| `sync` | `--project`, `--source` | Refresh the vendored RhoApp from a checkout. |

`--strict` fails on `owed`.

### `deploy`

| Command | Key flags | Purpose |
|---|---|---|
| `plan` | `--project`, `--network`, `--out` | Read-only app plan; refuses duplicates, missing dependencies (exit 3), identity mismatch, mainnet and — on testnet/mainnet for a non-demo project — a missing current MVP/release stage record (`StageGate`, exit 5). `--out` saves the envelope for `execute --plan`. |
| `execute` | `--project`, `--network`, `--plan`, `--dry-run`, `--execute`, `--keys` or `--wallet --password-stdin`, `--legacy-signing`, `--allow-live`, `--confirm`, `--op-cache` | Signed app deploy; the CLI decrypts the wallet in-process and applies the live gate. `--plan` is the file saved by `deploy plan --out`. |

### `project status`

```sh
rhobuilder --json project status --project <dir>
```

Read-only report over `design.json`, `.rhobuilder.json`, `.rhobuilder-contracts.json`,
`spec/flows`, `spec/lean`, `provenance.json`, `evidence/checks/` and `deployments/`. It
never runs `make`, Docker or the network. Badges are `Provenance`, `Gates (recorded)`,
`Scaffold`, `Implemented`, `Tested`, `Proved model`, `Owed`, `Not run`, `Refused` and
`Draft` (saved workspace design). A recorded gate result whose subject hashes no longer
match is reported as `stale`, not as a pass.

### `provenance`

```sh
rhobuilder --json provenance verify --project <dir>
rhobuilder --json provenance verify --project <dir> --strict --source-root .
rhobuilder --json provenance record --project <dir> --force
```

`verify` recomputes the hashes in `provenance.json`; it never trusts the stored values.
Protected origin files (`design.json`, `reuse-report.json`, `.rhobuilder.json`, the gate
scripts and the vendored Lean library) are a mismatch when changed. Generated contract,
flow and app files are expected to change during implementation: they are reported as
`modified` and only fail with `--strict-baseline`. `--strict` re-checks the template, the
gate manifest and each primitive's pinned `ORIGIN.json` against `--source-root`; an
unpinned primitive is `incomplete`, never a pass.

`record --force` writes an honestly labelled `adopted`/`snapshot` record for a project
this binary did not scaffold. It is not a scaffold claim.

### `check`

```sh
rhobuilder --json check --project <dir> --profile static|formal|full
rhobuilder --json check --project <dir> --profile static --record
rhobuilder --json check --project <dir> --profile static --record --out <file>
```

Runs the generated project’s Makefile gates. Exit 1 on a failed gate, 2 when nothing ran.
`--record` writes `evidence/checks/<profile>.json` with each gate's status, exit code and
output hash. Raw output is omitted by default because it can contain local paths or
accidental secrets; pass `--include-output` to keep it. A `not_run` gate, missing
provenance or provenance mismatch makes the evidence `ok: false`. The command's exit code
follows the gates; with `--record` a mismatch exits 1 and a `not_run` exits 2.

### `trace`

```sh
rhobuilder --json trace --project <dir>
rhobuilder --json trace --project <dir> --strict
```

Reports acceptance → component/arm → test → model claim coverage as
`rhobuilder.trace/v1`. `complete` means every requirement and every declared arm is
mapped; `incomplete` names the gaps; `broken` means a dangling/ambiguous reference or a
duplicate acceptance id. Default exits 0 unless `broken`; `--strict` exits 1 unless
`complete`. Mappings are authored in `design.json`; they are never inferred.

### `review`

```sh
rhobuilder --json review record --project <dir> --scope concept|mvp|release \
  --author <id> --reviewer <id> --model <provider:id>
rhobuilder --json review verify --project <dir> [--strict]
rhobuilder --json review show --project <dir>
```

`record` aggregates design, reuse, provenance, trace, formal, recorded gates, tests and
findings into `evidence/review.json` (`rhobuilder.review/v1`) and binds them to the
current subject hashes. It does not run `make`; run `check --record` first. `verify`
recomputes the subject and reports `stale` after any edit. `--strict` requires a passing
record with non-empty, distinct author and reviewer ids. Actor and model fields are
self-attested; the record never proves independent review. `review record` is CLI-only;
the plugin and MCP can only show and verify.

### `stage`

```sh
rhobuilder --json stage check --project <dir> --stage concept|demo|mvp|release
rhobuilder --json stage check --project <dir> --stage mvp --record
rhobuilder --json stage check --project <dir> --stage release --strict --source-root .
```

Evaluates the compiled-in stage requirements and writes `evidence/stage.json` with
`--record`. A stage passes only when every requirement is `pass`/`current`/`verified`/
`complete`; `not_run`, `stale` and missing evidence do not pass. `--strict` requires the
external-input re-check for `provenance.strict`. See [Stages and risk gates](stages.md).

### `new`

```sh
rhobuilder --json new <target> --design <design.json> --template full|headless --plan
rhobuilder --json new <target> --design <design.json> --template full|headless --apply
rhobuilder --json new <target> --design <design.json> --demo --apply
```

`--plan` is the default and writes nothing. `--apply` writes once. `--force` allows a
non-empty/outside-workspace target. `--demo` sets `"demo": true` and
`"workMode": "vibe"` in `.rhobuilder.json`, prefixes every code file with the
`DEMO CODE` banner, and makes `deploy plan`/`deploy execute` refuse the project with exit
5. The generated `make demo-check` fails if a later code file misses the banner.

## Exit codes

The CLI documents these broad meanings:

| Code | Meaning |
|---|---|
| 0 | success |
| 1 | refusal/drift or a failed project gate |
| 2 | usage/config/identity, invalid design, or `not_run` |
| 3 | missing pin or dependency |
| 4 | node unavailable |
| 5 | live gate/plan digest missing, a failed gate, or a demo project refused for deploy |
| 6 | unsafe key |

The mapping is not uniform: `design check` refuses with 2, `check --profile` uses 1 for
fail and 2 for not-run, `deploy plan` uses 3 for a missing dependency, `registry drift`
uses 1 for drift and 3 when pins are TBD/unavailable or nothing was checked, and
`baseline preflight` exits 1 on blockers. Read the JSON `status` and `hint` rather than
relying on the number alone; human mode prints the same hint as `next: …`.

## JSON envelope

Successful commands return a `schema` and `ok`. Errors use:

```json
{
  "schema": "rhobuilder.error/v1",
  "ok": false,
  "kind": "error",
  "error": {
    "type": "IdentityMismatch",
    "message": "…",
    "status": "identity_mismatch",
    "hint": "…",
    "field": "network"
  }
}
```

Design refusals use `rhobuilder.design-check/v1` with `ok:false` and `reuse.conflicts`
instead of the error envelope.

## Tool scripts

| Command | Purpose |
|---|---|
| `./launch-local.sh` | Local studio launch from a source checkout or package. Forwards `--check`/`--print-config`/`--dry-run`/`--headless` to `tools/launch_dsh.py`; refuses server-only options. `--dsh-home` selects the DSH home; the default is `$DSH_HOME`, else `~/.dsh`. |
| `sudo ./deploy-public.sh` | Deploy or upgrade the public multi-user server from `/opt/rhobuilder`: installs units/helper, validates the prepared config, restarts `rhobuilder-public` and checks `/healthz`. `--check` and `--dry-run` are read-only. It does not launch a studio. See [Public multi-user hosting](public-hosting.md). |
| `python3 tools/launch_dsh.py --hosted` | Private single-user server launch and the implementation engine under `launch-local.sh`. `--hosted` requires explicit `--dsh-home`/`--workspace`, strips server-wide provider keys and forwards `--host`, `--public-url`, `--trusted-host` and TLS flags to DSH; see [Hosting](hosting.md). |
| `python3 tools/devnet.py status|start|wait|onboard` | Safe local devnet lifecycle. |
| `python3 tools/package_release.py --check --build --self-test` | Complete release tarball. |
| `python3 tools/check_registry.py` | Registry shape/identity. |
| `python3 tools/vendor_install.py --check` | Vendored pinned terms. |
| `python3 tools/gate_sync.py --check` | Gates and hashes. |
| `python3 tools/check_docs.py [--book]` | Docs/README links, anchors, status, mode guide and optionally `docs/book`. |
| `python3 tools/export_skills.py` | Skill catalog export. |
| `make demo-check` (generated project) | Require the `DEMO CODE` banner on a demo project. |

## Launcher readiness

`./launch-local.sh --check --json` reports `dshHome` and its source (`flag`, `env`,
`legacy` or `default`), a home-relative `credentialStore`, `storedKeyRefs` (names only, never
values), `hosted` and, under `--hosted`, `hostedScrubbedRefs` (the provider ref names removed
from the environment, never values), `wallet` (path, configured, address only), and
`legacyKeyHome` when a key lives only in an older checkout-local store. The
`checks[]` entries include `hint` where a remedy exists and `requiredFor` for mode-only
checks. `modes` reports each work mode’s `selectable`, `missing`, `requires`, `recommends`,
`family`, `skillProfile` and `hint`; `selectedMode` defaults to the configured
`default_work_mode` (End-to-end unless `--work-mode` overrides it) and `modeNotice`
summarises per-mode warnings.

`--check --work-mode vibe|sysdev|end-to-end` evaluates that mode. SysDev/End-to-end use
Lean 4/lake, Docker and a healthy devnet when available; a missing tool is a warning, so
the mode stays selectable, the dependent checks report `not_run` and `--check` exits 0.
Only a broken core runtime keeps `setupRequired` and exits 2. The launcher also accepts
`--work-mode` as the default session mode and `--no-docs-build` to skip the mdBook build.
The studio serves the built manual at `/docs`.

## Environment

See [Install](install.md#environment-variables) for the full matrix. The most common are
`RHOBUILDER_REGISTRY`, `RHOBUILDER_TEMPLATES`, `RHOBUILDER_BIN`, `RHOBUILDER_WORKSPACE`,
`RHOBUILDER_NODE`, `RHOBUILDER_CONTAINER`, `RHOBUILDER_DEVNET`, `DSH_HOME` and
`DEEPSEEK_API_KEY`.

## Live gates

`--execute` on a live network needs `--allow-live` and a `--confirm` token binding
`network`, `networkId`, `genesis` and the plan digest. Mainnet is refused before HTTP.
See [Security model](security.md) and [Public testnet](baseline.md).
