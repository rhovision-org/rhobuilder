# Studio UI adversarial review

This is a read-only adversarial review of the rhobuilder studio as a user-facing product:
the DSH browser client, the host routes it calls, the launcher readiness data it renders,
the manual served at `/docs`, and the UI test suite. It was taken against `3d0f8a8` with a
clean tree. No live model turn or public network action was used.

Severity: **P1** blocks a documented loop; **P2** causes confusion, repeated failure or a
lost action; **P3** is polish. All reviewed items are **Fixed**; the verification table at
the end names the test that holds each one.

## Method

Three independent code-reading sweeps covered:

1. every file under `agents/deepseek/` (client, host, plugin, bridge, harness, assets) and
   the UI-relevant parts of `tools/launch_dsh.py`;
2. every testable UI claim in the manual, README and review pages against the client and
   host;
3. six user journeys in code, including failure branches, plus a keyboard/ARIA/focus,
   colour, wrapping and async-race checklist.

Findings are measured from source unless marked inferred. The review deliberately did not
treat a missing browser test as evidence that a behaviour works.

## State and correctness

| ID | Sev | Finding | Evidence | Disposition |
|---|---|---|---|---|
| S1 | P1 | A saved design cannot be reloaded or planned after a browser reload. The composer always starts from a hard-coded form; **Plan scaffold** uses only the in-memory save path; **Project status** lists workspace designs read-only. This contradicts the documented design→scaffold loop. | `agents/deepseek/ui/client.js:407-495`, `:2916-2963`; `docs/src/ui.md:55-57`; studio-spec AC38 | Fixed |
| S2 | P2 | No in-flight guards on **Validate draft**, **Save design.json**, **Plan scaffold** or the provider/wallet actions. A fast double-click can submit twice; the second save can surface a spurious `409`. | `client.js:441-495`, `:554-567`, `:2695-2715` | Fixed |
| S3 | P2 | A validation failure is written into the save state and rendered as "Design action failed". Validation also has no abort or request sequence, so an older response can overwrite a newer report. | `client.js:441-455`, `:638` | Fixed |
| S4 | P2 | The composer has no dirty flag and no unload protection. Edits are discarded silently when the panel unmounts or the tab reloads. | `client.js:431-435` | Fixed |
| S5 | P2 | **Re-check** in Readiness forces the host readiness cache for its own fetch, but the shared sidebar store calls the bare readiness URL and reads the 20 s cache. The sidebar can stay stale after Re-check; the manual and the red-team disposition describe different behaviour. | `client.js:3257-3292`, `:688-694`; `ui/index.js:649-651`; `ui.md:177-179`; `review/ux-red-team.md:36` | Fixed |
| S6 | P2 | The readiness `modeNotice` is computed for the launcher default mode (End-to-end), not the user's remembered last mode. A SysDev user can see "End-to-end selected" beside a SysDev chip. | `client.js:646-647`, `:3406`; `ui/index.js:664-668`; `launch_dsh.py:2685-2687` | Fixed |
| S7 | P2 | Wallet, funding and deploy failures render the raw CLI `error.message` and drop the structured remedy `error.hint`. | `ui/index.js:236-243`; `client.js:2066-2078`, `:2291-2294` | Fixed |
| S8 | P2 | Failures are swallowed in the quota catalog load, the composer gate's directory load/select, and default-model selection. `primeStudioConfig` is a one-shot: a failed first fetch is never retried. | `client.js:5059-5061`, `:5253`, `:5282`, `:1350-1361` | Fixed |
| S9 | P2 | Retrying the setup probe resets the selected provider to the first entry, even if the user had chosen another. | `client.js:5343-5350` | Fixed |
| S10 | P2 | The client session-token map is never pruned; tokens come from `Math.random` (about 41 bits) and scope the per-session skill root. | `client.js:1692`, `:4055-4057` | Fixed |
| S11 | P3 | `refreshModels` calls `ctx.remote.session.modelCatalog()` directly, without the partial-build guard the neighbouring code uses. A shell without that module raises a raw `TypeError`. | `client.js:4277-4287` | Fixed |
| S12 | P3 | The More-menu **Session controls** suffix shows only the mode label; the New Session chip appends `· warnings`. The manual describes the chip form for both. | `client.js:3478`, `:3711-3713` | Fixed |
| S13 | P3 | Copy says the UI is read-only and signing is CLI-only, although the wallet card creates/imports a wallet, funds it and executes a planned, confirmed deploy through the host CLI. | `client.js:5047`, `:3957`; `docs/src/faq.md:59-64` | Fixed |

## Accessibility and visual

| ID | Sev | Finding | Evidence | Disposition |
|---|---|---|---|---|
| A1 | P2 | The setup dialog, the signed-out/asleep dialog and the providers-empty fallback declare `role="dialog" aria-modal="true"` but do not trap focus, do not handle Escape and do not return focus to the trigger. | `client.js:2630-2848`, `:1535-1568`, `:5567-5602` | Fixed |
| A2 | P2 | Wallet and keystore inputs, the wallet network select and the active-session select have no accessible name. A disabled select for the custom provider's API looks editable but has an empty `onChange`. | `client.js:2332-2422`, `:2525-2585`, `:4586-4591`, `:2776-2784` | Fixed |
| A3 | P2 | In the collapsed sidebar the readiness footer renders only an 8px colour dot. Sighted users get no non-colour state; only screen readers receive the label. | `client.js:3597-3631` | Fixed |
| A4 | P3 | Long network ids, addresses and error paragraphs do not wrap. Only the deployed wallet address sets a break rule. | `client.js:829-831`, `:2299`, `:2787-2789` | Fixed |
| A5 | P3 | The `/rhobuilder/signed-out` page declares `color-scheme:light dark` but hard-codes light ink and paper. Badge tints are light-tuned `rgba` values. | `ui/index.js:1016-1024`; `client.js:50-56` | Fixed |
| A6 | P3 | Async "Saving…"/"Planning…" text and the setup-dialog error are not live regions. No contrast, focus or keyboard assertion exists in the suite. | `client.js:602`, `:617`, `:2787-2789` | Fixed |

## Documentation

| ID | Sev | Finding | Evidence | Disposition |
|---|---|---|---|---|
| D1 | P1 | Five current pages still describe the pre-red-team model: modes locked, End-to-end silently starting as Vibe, SysDev "unlocked", `--check` exiting 2 while a mode tool is missing. The code has made all modes selectable with warnings since the red-team fix; `modes.md` is correct. | `docs/src/start.md:13-17`, `:39-42`; `faq.md:7-16`; `install.md:14-21`, `:42-43`; `command-reference.md:278-284`; `glossary.md:13-15`, `:40-42` | Fixed |
| D2 | P1 | The FAQ and the fitness-review boundary say the UI never funds or executes deploys. That has been false since the wallet card landed: funding and a planned, confirmed execute are supported; only plaintext-key custody and direct signing stay out of the UI. | `docs/src/faq.md:59-64`; `docs/src/review/non-technical-fitness.md:91-95` | Fixed |
| D3 | P2 | `ui.md` lists three examples but the UI shows four fixtures; lists `Not running`, which no code emits; says the More-menu row shows `· warnings`; claims a CLI `install` handoff that does not exist; and omits the starter chips and dashboard header buttons. | `docs/src/ui.md:59-69`, `:77-84`, `:168` | Fixed |
| D4 | P3 | `README.md` calls the modes "gated" while the same page says they are always selectable. | `README.md:72` | Fixed |
| D5 | P3 | `non-technical-fitness.md` cites the skill at the wrong root; the file is `agents/deepseek/skills/rhobuilder-build.md`. | `docs/src/review/non-technical-fitness.md:40` | Fixed |
| D6 | P2 | The docs-claims gate measures six numeric counts on `index.md` and lints backtick paths only on claim pages. It cannot detect qualitative drift such as "modes are locked" or a path typo on any other page. | `docs/claims.toml`; `tools/check_doc_claims.py:93-125` | Fixed |

## Tests

| ID | Sev | Finding | Evidence | Disposition |
|---|---|---|---|---|
| T1 | P2 | The client tests use a fake React whose `useState` returns the initial value and `useEffect` does nothing. No test can exercise a busy toggle, an async race, a cache path, a focus trap or a state transition. | `agents/deepseek/ui/test/client.test.mjs:9-23` | Fixed |
| T2 | P3 | There is no browser, visual, keyboard or contrast suite; host tests use a stub CLI, so envelope-shape drift reaches runtime only. | `ui/test/` | Fixed |

## Not reproduced

Two claims from the first sweep did not survive verification and are not defects:

- **"`requiredFor` is never populated, so 'not used in this mode' is dead code."** False.
  The probe helpers pass `required_for` (`tools/launch_dsh.py:1891-1949`) and a live
  `--check --work-mode sysdev --json` returns
  `lean/lake/docker/devnet -> ["sysdev", "end-to-end"]`; the client consumes it at
  `client.js:772-799`, and `ui.md:50-51` is accurate. The plan adds a regression test
  rather than removing the label.
- **"`selectedMode` defaults to Vibe."** The code defaults to
  `studio.default_work_mode` (End-to-end) at `launch_dsh.py:2311-2317`. Only the command
  reference was wrong (D1).

## What passed

- Every error kind has a status and hint; the plugin/bridge preserves structured
  refusals, and the wallet/deploy path is the only UI route that drops the hint (S7).
- The deploy plan token stays server-side with a 10-minute TTL; the client cannot supply
  its own confirmation token (`ui/index.js:1736-1790`).
- Design save is contained (absolute/`..`/symlink escapes refused), validates through the
  CLI, and writes atomically at mode 0644 (`ui/index.js:1215-1315`).
- All three work modes are always selectable, and the host never downgrades to Vibe
  (`client.js:3790-3928`; `ui/index.js:326-373`).
- The connection/sign-out state machine is single-flight, classifies 401/403/503
  correctly, and its modal has no dead-end Reload (S1 in the dead-end audit is fixed).
- Readiness never renders `Ready` while loading or errored; the sidebar keeps the last
  good value and exposes the error (`client.js:3303-3354`).
- Mainnet is disabled in the wallet network select before any request.

## Dispositions and tests

| Item | Fix | Test |
|---|---|---|
| S1 | Saved designs load through a contained `GET /design-load`; Project status offers **Load into composer** and **Plan scaffold**; the composer posts a loaded design unchanged until edited. | `composer.test.mjs` (loaded design, workspace row); `host.test.mjs` (design-load, cache invalidation) |
| S2 | One in-flight action per composer; buttons disabled; wallet/setup actions already guarded by `busy`. | `composer.test.mjs` (double-click validate/save) |
| S3 | Validate has its own error state and request guard; label is **Design check failed**. | `composer.test.mjs` (validate failure is not a save failure) |
| S4 | Dirty flag, **Unsaved changes** badge, unload warning, cleared on save. | `composer.test.mjs` (edit marks dirty) |
| S5 | Sidebar refresh forces `refresh=1` for readiness; Dashboard and sidebar share one store. | `status.test.mjs` (only readiness is force-refreshed) |
| S6 | `modeNoticeFor` reads the selected mode; readiness and footer use it. | `status.test.mjs` (mode notice, readiness status) |
| S7 | Host forwards the CLI `hint`; wallet errors render message + hint. | `host.test.mjs` (wallet hint); `status.test.mjs` (failure text) |
| S8 | Quota and composer-gate failures are named; priming retries; default-model failure is visible. | `status.test.mjs` (quota, gate reason); `ComposerGate` load-error effect |
| S9 | Provider retry keeps the current selection. | `status.test.mjs` (provider choice) |
| S10 | Web Crypto tokens (12 bytes hex) and token pruning. | `status.test.mjs` (token shape, pruning) |
| S11 | `refreshModels` uses the partial-build guard. | `status.test.mjs` (catalog failure reason); `callWithin` contract |
| S12 | More-menu suffix includes `· warnings` when degraded. | `status.test.mjs` (More-menu row) |
| S13 | About, dashboard and CLI-handoff copy name the real key/signing boundary. | `client.test.mjs` (dashboard copy); `test_ui_docs.py` (FAQ boundary) |
| A1 | `useDialogFocus` traps Tab, closes on Escape and restores focus on all three dialogs. | `a11y.test.mjs` (setup, signed-out) |
| A2 | Accessible names on wallet/keystore controls; dead API select replaced by static text. | `a11y.test.mjs` (wallet names) |
| A3 | Footer status uses colour plus shape. | `a11y.test.mjs` (dot shapes) |
| A4 | Long ids, addresses and errors set `overflowWrap:anywhere`. | `a11y.test.mjs` (wrapping) |
| A5 | Signed-out page uses theme variables and dark media query; badge tints use `color-mix`. | `host.test.mjs` (dark media block); `contrast.test.mjs` |
| A6 | Async errors use `role="alert"`; progress uses `role="status"`. | `a11y.test.mjs` (announced setup error); `composer.test.mjs` |
| D1 | Stale lock/downgrade/exit-2 copy corrected on the five pages. | `test_ui_docs.py` (mode lock/downgrade) |
| D2 | FAQ and fitness review state the current wallet/funding/deploy boundary. | `test_ui_docs.py` (FAQ, fitness) |
| D3 | `ui.md` names all four fixtures and the real labels/handoff. | `test_ui_docs.py` (fixtures, labels, handoff) |
| D4 | README says always-selectable, not gated. | `test_ui_docs.py` (README) |
| D5 | Fitness review cites the real skill path. | `test_ui_docs.py` (fitness path); path lint |
| D6 | All docs pages are path-linted; a narrow phrase guard covers mode copy. | `test_check_doc_claims.py`, `test_ui_docs.py` |
| T1 | Stateful hook runtime for client tests. | `harness.selftest.test.mjs` |
| T2 | Keyboard/focus/contrast assertions added. | `a11y.test.mjs`, `contrast.test.mjs` |

## Verification

```sh
make ui-test
make launcher-test
make docs-check
make doc-claims-check
make check
```

The UI changes are verified by the stateful harness and the host route tests; no live
model turn, devnet or public network is required.
