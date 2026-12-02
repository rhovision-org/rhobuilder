# User-facing dead-end audit

This audit was prompted by [issue #18](https://github.com/rhovision-org/rhobuilder/issues/18):
the launch-time "Connect a model provider" modal showed DeepSeek selected and a large
**Connect DeepSeek** button, but clicking it produced only a "micro refresh" and the
modal stayed. Isolating that bug exposed a class, so the review was widened to every
user-facing surface: the studio browser client, its host routes, the Rust CLI, the
launcher and Python tools, the DSH plugin, and the MCP server.

Disposition vocabulary: **Fixed** (code and tests changed), **Mitigated** (the dead end
is removed but a follow-up remains), **Accepted** (deliberate), **Open** (not addressed
in this pass). Severity: Critical (blocks first run), High (blocks a core loop), Medium
(confusing but recoverable), Low (polish).

## Method

For every interactive control and command we traced the trigger through loading,
success, failure, timeout and the next available action. A finding was recorded when a
user could not tell what happened or could not proceed:

| Class | Meaning |
|---|---|
| Silent failure | completes with no visible outcome or error |
| Unbounded wait | spinner/wait with no timeout, retry, or reason |
| Trap | blocking modal/route with no close, skip, or back |
| Disabled-without-reason | cannot be used and does not say why |
| Misleading state | label/status contradicts the real state |
| False empty state | "none / 0" shown when the fetch failed |
| Partial-build TypeError | a missing capability surfaces as a raw exception |

The executable checks are the pure `internals` tests in
`agents/deepseek/ui/test/client.test.mjs`, the host route tests, `tools/tests/`, and the
plugin/MCP test suites.

## Studio UI

### Root cause of issue #18

The first-run gate treated `wallet.locked !== false` as "the wallet still needs setup".
The host reports `locked: walletSession.password === null`, so a configured wallet is
locked after every process restart. The provider-titled modal therefore opened on every
launch, even with a stored DeepSeek key and a routable model. `submit` then saved the
provider settings, saw the still-locked wallet, set `firstRun(true)` and returned
without a message: the visible "micro refresh". Completing the wallet through the
embedded card updated dead state and never closed the dialog.

The fix separates **missing** from **locked** (`walletMissing` vs `walletLocked`), makes
the probe settle before deciding, renders an explicit success/next-step notice, closes
the dialog when both steps are ready, and adds `Skip for now` / `Retry` actions.
A configured-but-locked wallet no longer blocks the composer; readiness offers
**Unlock wallet** on demand.

### Findings

| ID | Severity | Finding | Disposition |
|---|---|---|---|
| D1 | Critical | Locked wallet forced the provider modal; Connect had no visible outcome; wallet completion did not close the dialog | **Fixed** — split missing/locked, explicit notices, `onWalletChanged` recomputes and closes |
| D2 | High | Launch probe `Promise.all` had no timeout; the composer could say "Checking model providers…" forever | **Fixed** — 8 s `withTimeout` around the probe, catalog fetch and provider reads; `gateReason({stalled})` |
| D3 | High | Provider catalog failure showed a Close-only fallback | **Fixed** — Retry, Skip and actionable copy |
| D4 | High | `configurationOps` omitted `api`/`models` for `llm-pi-ai` providers and the DeepSeek `apiKeyEnv` | **Fixed** — pi-ai writes `displayName/apiKeyEnv/api/models`; DeepSeek writes `baseURL/apiKeyEnv` and never an id-only model list (which would disable the official `/models` listing) |
| D5 | Medium | Copy buttons silently no-oped when the Clipboard API was denied or unavailable | **Fixed** — async `copyText` with an `execCommand` fallback; `CopyButton` shows Copied / Copy failed |
| D6 | Medium | Readiness "Set up wallet" landed on the provider top; no unlock action after restart | **Fixed** — wallet focus intent and an **Unlock wallet** action |
| D7 | Medium | Studio model-catalog and credential-describe failures were swallowed; "No key" could be false | **Fixed** — errors are shown and the badge reads "Key status unavailable" |
| D8 | Medium | Disabled Apply/Save controls had no reason; `applyModel` returned silently | **Fixed** — titles name the prerequisite; `applyModel` sets an error |
| D9 | Medium | `startSession` assumed `session.create`; a partial DSH build raised a raw TypeError | **Fixed** — `sessionCreateBlocker` gives a guided message |
| D10 | Low | Failed fetches still rendered "none installed" empty states | **Fixed** — errors suppress the empty copy; the preflight badge says "blockers unknown" |
| D11 | Low | Keystore file read failure was swallowed | **Fixed** |
| D12 | Low | Wallet address copy bypassed the shared copy path | **Fixed** |
| D13 | Low | Quota billing-link fetch failure is silent | **Accepted** — the notice still offers key replacement |
| D14 | Low | Settings writes are unfenced | **Accepted** — one user per studio process |
| D15 | Low | Mainnet option was disabled with no reason | **Fixed** — option title names the refusal |
| D16 | Low | Starter buttons are disabled in a partial build | **Accepted** — DSH-owned surface |

## Rust CLI

| ID | Severity | Finding | Disposition |
|---|---|---|---|
| C1 | High | `deploy plan` exited 0/`ok:true` with `missingDependencies`, hidden in human output | **Fixed** — refuses with `MissingDependency`, exit 3 |
| C2 | High | `registry drift` exited 0 when every pin was unavailable/TBD and nothing was checked | **Fixed** — skipped pins are counted and fail with exit 3 |
| C3 | High | `baseline preflight` exited 0 with blockers unless `--strict` | **Fixed** — blockers always exit 1; `--strict` is now accepted but not needed |
| C4 | High | `new` human refusal hid schema validation detail | **Fixed** — prints failing design/reuse checks and missing primitives |
| C5 | Medium | `check` `not_run` overloaded exit 2 and emitted no error envelope | **Fixed** — `kind: not_run` with a hint; human output prints gate output |
| C6 | Medium | `baseline keygen` used exit 2 for unsafe-key/keystore errors | **Fixed** — exit 6, consistent with every other key command |
| C7 | Medium | `deploy execute --plan` expected an undocumented file nothing produced | **Fixed** — `deploy plan --out` writes the envelope; help names it |
| C8 | Medium | `wallet unlock` claimed a state no later command used | **Fixed** — reports a one-process password verification and re-supply requirement |
| C9 | Medium | `registry list` returned `ok:true, count:0` for a typo'd filter | **Fixed** — validates network/owner/kind and names the known values |
| C10 | Medium | Identity-mismatch JSON omitted `error.hint`/`status` | **Fixed** — standard error fields are added |
| C11 | Medium | Missing key role was labeled `UnsafeKey`; stale-state error omitted the file path | **Fixed** — `MissingKey`/`State` kinds and the path |
| C12 | Medium | Non-JSON errors omitted the hint | **Fixed** — human mode prints `next: …` |
| C13 | Low | `wallet status` reports a missing wallet as exit 0 | **Open** — changing the exit code needs a compatibility decision |
| C14 | Low | `--apps ""` produced an empty success plan | **Fixed** — an empty filter is a usage error |
| C15 | Low | `new --plan` was silently ignored | **Fixed** — the help states that planning is the default |
| C16 | Low | `design report` is identical to check/validate | **Accepted** — documented alias; JSON already carries the report |
| C17 | Low | `CallFailed`/`FundingError` used the node-unreachable hint | **Fixed** |
| C18 | Low | `baseline verify` reported corrupt state as missing | **Fixed** — `corrupt`/`unreadable` with the path and detail |
| C19 | Low | `TermTooLarge` mapped to the gate-failure hint | **Fixed** — a dedicated hint names the 64 KiB cap |
| C20 | Low | `new --force` cannot allow `..` targets | **Accepted** — the help text now matches the safety rule |
| C21 | Low | Wallet create/import skip the workspace path check | **Open** — encrypted files lower the risk; needs a product decision |
| C22 | Low | Human plan commands never printed the confirmation token | **Fixed** — baseline plan/run and deploy plan print it |
| C23 | Low | `formal check` did not name `formal sync` and hid hash detail | **Fixed** — vendor hint plus expected/actual hashes |
| C24 | Low | `--password-stdin` drained stdin to EOF and looked hung | **Fixed** — reads one line |
| C25 | Low | JSON-encode failure exits 1 | **Accepted** — internal failure |

## Launcher and tools

| ID | Severity | Finding | Disposition |
|---|---|---|---|
| L1 | High | `gate_sync --json` printed human text *and* JSON on stdout | **Fixed** — JSON only; errors and hint are in the envelope |
| L2 | High | `devnet up/onboard/start --dry-run` printed "ok" while nothing ran | **Fixed** — "dry run; nothing executed" |
| L3 | High | A stopped Docker daemon was reported as a missing container and advised a recreate | **Fixed** — `daemonDown` and a start-the-daemon next step |
| L4 | Medium | `vendor_install --check` said ok while silently skipping the pinned-blob re-check | **Fixed** — `siblingChecked` plus a warning; `--strict` fails |
| L5 | Medium | `devnet wait` looped silently | **Fixed** — progress line with attempt and remaining time |
| L6 | Medium | `devnet start` unhealthy-after-wait had no hint | **Fixed** — hint and wait command |
| L7 | Medium | `status` exited 2 while `wait` exited 4 for the same unavailable node | **Fixed** — status uses 4 |
| L8 | Medium | `launch_dsh --check` called a parse-only registry probe "ok" | **Fixed** — says "declarations present" and points to `make registry-check` |
| L9 | Low | `gate_sync` failures had no remedy | **Fixed** |
| L10 | Low | `gate_sync --write --check` silently ignored `--check` | **Fixed** — the pair is refused |
| L11 | Low | registry/docs/skills/vendor failures listed problems without a next step | **Fixed** — each prints a remedy |
| L12 | Low | `vendor_install` git failure escaped as `SystemExit` | **Fixed** — caught and reported in the envelope |
| L13 | Low | `export_skills --catalog-json` ignored `--root` | **Fixed** |
| L14 | Low | `--dry-run` omitted the argv preview when DSH was unresolved | **Fixed** — says why |
| L15 | Low | `up --execute` without consent was labeled "setup required" | **Fixed** — "consent required" |
| L16 | Medium | Normal launch did not probe the plugin/MCP | **Fixed** — syntax and binary presence checks at launch |
| L17 | Medium | Invalid explicit `--rhobuilder`/`--dsh`/`--node` paths were silently replaced | **Fixed** — refuses and names the bad path |
| L18 | Medium | MCP `--binary` ENOENT was discovered only per tool call | **Fixed** — checked at launch |
| L19 | Low | A malformed `harness.toml` failed with a bare key name | **Fixed** — names the file and table |

## Plugin and MCP

| ID | Severity | Finding | Disposition |
|---|---|---|---|
| P1 | High | The bridge collapsed every structured `ok:false` document into "unknown refusal" | **Fixed** — only the standard error envelope throws; refusals reach the renderer |
| P2 | Critical | `rhobuilder_registry` rendered get/graph/verify/drift as "registry ?: 0 item(s)" | **Fixed** — shape-aware renderers |
| P3 | Medium | `rhobuilder_plan` hid `missingDependencies` while the description claimed a refusal | **Fixed** — C1 refuses; the renderer shows any missing roots |
| P4 | Low | Timeout/abort/overflow errors lost the remedy | **Fixed** — messages name the next step |
| P5 | Low | MCP protocol negotiation is hard-coded and modern errors lack `_meta` | **Open** — needs protocol work |
| P6 | Low | A non-JSON child failure dropped stderr | **Fixed** — stderr is appended |

## Verification

- `agents/deepseek/ui/test/client.test.mjs`: `setupNeeds` (locked versus missing), action
  labels/notices, timeout, copy fallbacks, stalled gate, provider ops, wallet-only dialog.
- `tools/tests/`: devnet dry-run headline, Docker-daemon-down status, wait progress,
  explicit-path refusal, plugin syntax probe, `gate_sync --json`, provider declarations.
- `crates/rhobuilder-cli`: empty app filter, new error kinds, `deploy plan --out` parse.
- `agents/deepseek/plugin/test/` and `mcp/test/`: structured refusals survive; registry
  shapes render; timeout/overflow/stderr carry a remedy.
- `make check` (Rust, UI, plugin, MCP, launcher, registry, gates, docs, package).

## Accepted limitations and follow-ups

- One-click faucet/devnet funding moves value on a single explicit click; deploy still
  needs plan → confirm.
- The modal does not trap focus or handle Escape.
- DSH-owned chrome (More, Feedback, credits, Open configuration file) is untouched.
- Settings writes are unfenced; one user per studio process is the supported model.
- `wallet status` keeps exit 0 for "no wallet" until a compatibility decision is made.
- Wallet create/import outside the workspace needs a deliberate decision.
- MCP protocol negotiation (`_meta`, modern error metadata, version fallback) is Open.
- Anything needing a DSH fork, a new overlay slot, or a cross-repo change is out of scope.

The stop rule: a finding that needs a new DSH API/slot, a harness format change, a
cross-repo change, or more than roughly 50 lines is recorded rather than folded into
this pass.
