# Changelog

## Unreleased

- New rhobuilder icon throughout the studio, favicon, manual and feedback form, and the new
  logo lettering at the top left of the sidebar.
- Add a feedback form at `/docs/feedback.html`, linked from DSH's first-run Preview Notice.
  Submissions pass a self-hosted ALTCHA proof-of-work check and are stored by the public
  control plane. Server-owner admins read them at `/admin` and are told at sign-in when
  messages are waiting. This replaces the `deploy/feedback` email relay, which was never
  installed.
- Fix keyboard access to DSH's first-run Preview Notice: the setup dialog underneath no
  longer captures Tab and Escape while a DSH modal is on top.
- Close the remaining key-security gaps. Agent file/search tools now run behind a
  fail-closed workspace read guard; units and wrappers disable core dumps and hide process
  metadata; a real-DSH key-boundary canary checks memory-only launch keys and the bash PID
  namespace. Headless/hosted provider keys require an explicit
  `--provider-key-source env|fd|stdin`, are delivered once over a private Unix socket into
  DSH memory, and hosted persistent sources require an approved `changes/security/` record
  and a validated systemd-stdin root-only secret file. `spec/security.json` now has zero
  owned gaps.
- Harden user key security and add a management-of-change gate. Interactive provider
  keys are now held only in studio process memory through the DSH credential seam, legacy
  provider refs are purged with a rotation warning, browser storage is forbidden, and
  interactive web launches scrub provider refs from child environments and ignore
  `.env`/environment key sources. Wallet scrypt cost rises to `N=2^17`, with bounded
  parameters, weak-password rejection on every import, atomic migration and tested KDF
  vectors. `admin remove --delete-home` now deletes validated home/state paths; OAuth mock
  and smoke IdPs validate client credentials; env secret fallbacks and the decorative
  nonce are removed; per-user units no longer write shared docs; the instance helper
  checks env-file ownership/mode. Added `docs/src/key-security.md`,
  `docs/src/key-security-audit.md`, `docs/src/security-change-process.md`,
  `spec/security.json`, `changes/security/`, CODEOWNERS path scopes and
  `make security-change-check`/`security-check` with CI enforcement.
- Add a repository-wide specification audit and assurance ledger. `spec/sources.json`
  classifies every tracked file as a governing specification, code surface or explicit
  exclusion; interface and protocol ledgers bind claims to owners, tests and owned gaps;
  `tools/check_spec_coverage.py` (`make spec-check`) validates coverage, check mappings and
  generates `docs/src/spec-coverage.md`. The audit closes symlink escape in token-scoped
  skill roots, makes the auth model assert all seven named predicates with new revoke/
  expiry/stale-completion traces, extracts every studio host route and CLI command surface,
  records formal/gate/stage/registry gaps explicitly, and corrects stale docs and optional
  prerequisite `not_run` statuses. The follow-up closes the recorded gaps: shared
  Python/Rust obligation vectors, stage-copy and strict registry-schema checks, RhoApp
  axiom and bookable-service formal gates, chain fault-injection tests for
  finality/cache/retry, placeholder pins forced to `unverified`, historical evidence
  authority checks, and fixture suites for the checkers.
- Separate local studio launch from public server deployment. `./launch-local.sh` is the
  one local entry point for a source checkout or package and refuses server-only options;
  `sudo ./deploy-public.sh` deploys a prepared public server from `/opt/rhobuilder`,
  installs/updates units, validates config, restarts and health-checks the control plane.
  The public control-plane daemon moved to the internal
  `deploy/public-hosting/run-control-plane.sh`; `launch-rhobuilder-public.sh` is only a
  compatibility shim for previously installed units, and packaged `launch-rhobuilder.sh`
  delegates to `launch-local.sh`. Docs, package self-tests and artifact checks enforce the
  split.
- Add an auth process model and red-team audit, and normalize authentication at every
  owner boundary. DSH entry routes (`/` and `/index.html`) now share the branded sign-in
  projection with canonical launch-token redirects; the public proxy and WebSocket path
  never forward DSH 401 bytes; a thrown admission fails closed. Registry identity epochs
  revoke old sessions/instances on remove/re-add or disable, rotated launch tokens recover by
  restarting one fresh instance instead of looping through `/login`, and the browser state
  distinguishes retryable capacity from sleep and syncs sign-out across tabs. The real-DSH
  smoke now drives real entry routes and a headless browser checks the visible page.
- Add a state-management model, audit and concurrency hardening for multi-user auth. The new
  [state model](docs/src/state-model.md) names authoritative records and owners, with stable
  clauses and a `state/registry.json` + `tools/check_state_model.py` traceability check. The
  audit fixes instance admission/stop/reauth/sweep races with generation-guarded leases and
  serialized controller work, ties an instance's lifetime to the principal's last session
  (including expiry and control-plane restart), makes the wallet unlock a leased capability
  drained on lock, and makes launch URLs fresh and validated per start.
- Replace DSH's bare `dsh web authentication required` page with a branded, actionable
  **Sign in required** page at the studio entry (`/`): it explains that the browser lacks a
  valid session cookie and gives the exact recovery step for local, private-hosted and
  public environments (launcher `?token=…` link, host/port note, or OAuth `/login`). Valid
  launch-token redirects and authenticated SPA serving are preserved, and an untrusted Host
  receives a clear 403 message.
- Put public multi-user hosting under blocking CI and release coverage. Added
  `public-hosting` (offline process/artifact contracts; systemd-analyze, nginx -t,
  shellcheck, visudo, launcher `--check` and error paths) and `public-hosting-real` (pinned
  DSH two-user smoke through the real control plane and real hosted instances, no model key)
  CI jobs; process-level control-plane, artifact-contract, instance-helper, admin-CLI and
  package-inclusion tests; public-hosting artifacts plus `launch-rhobuilder-public.sh` in
  the release tarball and package self-test; and public-vs-private CI documentation, claims
  and access-intent bindings.
- Add a distinct public multi-user hosting mode. `./launch-rhobuilder-public.sh` runs an
  OAuth (GitHub/Google) control plane at one origin; each authenticated, provisioned user
  gets an isolated `rhobuilder-public-instance@<user>.service` with a private `DSH_HOME`,
  workspace, encrypted wallet and provider-key store, while the browser sees the existing
  SPA. The control plane holds DSH auth cookies server-side, checks Host/Origin and OAuth
  state/PKCE, proxies HTTP/WebSocket, re-auths once on upstream 401, stops idle instances,
  evicts at `maxActive`, and never sees provider keys or wallet passwords. Added
  `--environment local|private-hosted|public`, URL-file capture for hosted units,
  environment-aware studio copy, `deploy/public-hosting/` (config, admin provisioner,
  root instance helper, systemd units, TLS example, tests), AC65–AC67, and public-vs-
  private environment documentation.
- Remove the REV-gated gateway. Its initial REV access page, per-tenant gateway,
  Makefile/CI target, access-intent bindings and docs are gone. The rhobuilder UI wallet,
  faucet and generated template wallet remain.
- Add a falsifiable access intent and phase-transition test suites. `access/intent.json`
  declares the two independent capability paths (provider key and deploy wallet), their
  transitions, the network matrix, the agent boundary rules and every surface route/tool.
  `tools/check_access_intent.py` compares that intent symmetrically with the source, binds
  every claim to one named test by an adjacent `@access` tag, renders
  `docs/src/access-model.md` deterministically and fails a zero count or a stale page. New
  suites cover provider/declarations transitions, create→backup→fund and faucet
  cancel/retry, environment and tenant network resets, host locked/plan/TTL/429 routes,
  Rust faucet and
  devnet-funding transports, the CLI devnet-local/testnet-gated/mainnet-refused matrix, and
  the generated template's `rholo` state machine, `eip1193` read-only helpers and
  `WalletAccess` transitions. Agent rules are now checked (`AGENTS.md` anchors, plugin/MCP
  tool snapshots, template signing allowlist, `run_suites` exit-2 `not_run`), and
  `make access-test` joins `make check` and CI. `make network-live` probes a local devnet
  and public testnet read-only and returns `not_run` exit 2 when unreachable; it never
  funds or deploys.
- Add r-wallet-style wallet access. The rhobuilder UI and generated web template can
  connect MetaMask or Brave Wallet read-only, derive the matching rholo REV address, show
  its balance, switch devnet/testnet and request test REV in one click with an honest
  `requesting → accepted → waiting → funded` status. A generated test wallet downloads an
  encrypted V3 keystore before funding. MetaMask/Brave cannot sign rholo's D-1
  DER-over-BLAKE2b deploy signature, so deploy signing remains CLI-owned. The studio now
  presents the AI-provider key and crypto wallet as independent setup paths, and the
  provider-declarations failure no longer masks the wallet path. Fixes the browser-only
  `Illegal invocation` error from calling a timer through a method receiver. The CLI gains
  `wallet address --eth`, address-only `balance`/`fund`, and `wallet export-keystore`; the
  testnet faucet no longer requires an approved campaign (deploys still do), and the studio
  spec now carries a narrow, documented keystore-export exception.
- Harden the wallet access work after an independent audit: fix the export
  `--password-stdin`, capability-gate the launcher against stale release binaries, follow
  the chosen EIP-1193 provider and make Disconnect persistent, keep the provider/wallet
  setup paths independent, cancel stale faucets on network change, add the real `waiting`
  state, rate-limit/cache/bound the gateway balance read and fix the faucet identity,
  cooldown and 202 semantics, and add real-CLI, launch-smoke and gateway bundle/limit tests.
- Carry the rhogov #143–#145 signed-write lessons into the builder. The testing, deploy,
  platform, standards and design skills now require a genesis-bound signature, a receipt
  persisted before the POST, settlement at the inclusion block, lost-reply/reload and
  finalized-error cases, one-effect assertions, pinned release artifacts, and fail-on-flaky
  evidence; generated projects inherit the rules in `AGENTS.md` and the harness README.
  `make sdk-signing-test` runs the pinned `rcash-sdk` `signing_domain` tests that
  `cargo test --workspace` cannot, `make sdk-signing-check` fails when none are collected,
  CI runs the tests, and `make check` includes the collection check.
- Publish the adversarial studio UI review and harden the client. A saved design can be
  reloaded into the composer and planned after a browser reload; validate/save/plan have
  one in-flight request, separate failure copy and unsaved-change protection. Readiness
  follows the remembered mode, Re-check forces the shared sidebar store, wallet failures
  keep the CLI remedy hint, and silent catalog/default-model failures are named. Dialogs
  trap Tab, close on Escape and restore focus; wallet controls are labelled; the collapsed
  status adds shape to colour; long ids wrap; the signed-out page follows dark mode. The
  client tests gain a stateful hook runtime, and the docs gate now lints paths on every
  page with a narrow guard against the stale locked/Vibe-downgrade copy. See
  [Studio UI adversarial review](docs/src/review/ui-adversarial-review.md).
- Unblock the signed write path behind the existing live gates. Adopt the D-1-capable
  `rcash-sdk` (`a27e3a8…`), pin the trusted network/shard/genesis from the registry, refuse
  a missing or mismatched identity before signing, segment operation caches by genesis and
  make `--legacy-signing` an explicit devnet-only opt-in. Root verification now requires a
  finalized block and records the deploy id, block hash/number, scheme and genesis; verified
  install roots are consumed as dependencies, a previous-genesis manifest is ignored and a
  release/install disagreement is `RootConflict`. Live writes additionally need an approved
  `registry/campaigns/<network>.json` for the exact identity, window, apps, spend and pins.
  `baseline preflight` reports SDK, HTTP-admission, campaign, stage, root and pin blockers;
  `make d1-node-test` qualifies a disposable patched node without touching public testnet.
- Add the mainnet activation gate. `registry/networks/mainnet.activation.json` and
  `rhobuilder registry activation --network mainnet` recompute eight prerequisites from
  files without HTTP; every mainnet write path returns `MainnetRefused` with the unmet
  names. The profile stays `unavailable`/`refused`, and a premature flip fails
  `registry-check`. See [Mainnet](docs/src/mainnet.md).
- Public testnet live remains **not run**: rholo#729 is open, the client release publishes
  no verified roots and HTTP admission is `pending`. The D-1 and campaign work makes a
  single-app signed campaign executable once those external prerequisites and the TBD pins
  land.
- Make studio disconnects and sign-out explicit for issue #23. A tab that wakes from sleep,
  restores from bfcache or loses its connection probes `/rhobuilder/api/health`, asks DSH to
  reconnect when it is not connected, and blocks the composer. Reconnecting, offline,
  unreachable and refused states are slim banners; **signed out** and **studio asleep** are
  centered dialogs whose primary action is **Sign in again**. A hosted studio opens its
  account page; a local studio accepts the masked launcher link (same-origin, one-time
  preflight, never stored). **Settings → Rhobuilder settings → Studio session → Sign out of
  this browser** clears this browser's `dsh-auth-*` cookie in place and shows the dialog via
  the JSON sign-out response; the no-JS form still reaches the signed-out page. It does not
  stop the studio or rotate the launch token. Hosted studios show the gateway's idle window
  (when known) without a countdown. The raw `client api: … NetworkError (gateway/internal)`
  text is DSH's transport report; the docs now explain that it means the prompt did not run
  and work is saved.
- Declare the first release's public-testnet scope as read-only. `chain probe`,
  `registry verify`, `baseline preflight`, `baseline plan` and `baseline run --dry-run`
  are supported without a key, signing or POST; signed writes were deferred at this point
  and are superseded by the D-1/campaign entry above. Record the
  December 4 identity qualification (`testnet-c21611d1de2d748`, genesis
  `c21611d1de2d748727489cca89fdaed7e9187f0235e7e10f41bff6ec6b7acdd3`, node build
  `f7517ee122689f29a1448380dd881e30d3b44b5d`, client release binary SHA-256
  `0a2b7fdce8ba9036b40e58a05bde46e2b1a7a8799e1ef94fa5f8b3ceb31c6b35`) and keep live
  signing gated. See [Public testnet](docs/src/baseline.md#signed-path-status).
- Add repository governance and a documentation-claim gate. `docs/claims.toml` declares
  page spans with probe names; `tools/check_doc_claims.py` substitutes measured counts,
  fails on a zero probe, refuses a declaration that carries a value, and checks referenced
  paths. `docs/src/stages.md`, `risks.md` and `roadmap.md` record the stage DoD, risk
  register and six-slice roadmap; `CONTRIBUTING.md` and the issue/PR templates require a
  bounded outcome, owner, first slice, acceptance evidence and non-goals.
- Add compiled-in project stages. `rhobuilder stage check --stage concept|demo|mvp|release`
  evaluates the fixed requirement vocabulary and writes `evidence/stage.json` with
  `--record`; missing, stale or `not_run` evidence cannot pass. Non-demo testnet/mainnet
  `deploy plan` now requires a current MVP or release stage and refuses with `StageGate`
  (exit 5); devnet plans report `stage.ok: false` and continue. Deploy plans carry a
  `provenanceDigest`, and `deploy execute --plan` rejects a mismatch. `project status`
  adds a `Stage` badge, and `stages.toml` is shipped as a readable copy of the compiled-in
  definitions.
- Add hash-bound review records. `rhobuilder review record --scope concept|mvp|release`
  aggregates design, reuse, provenance, trace, formal, recorded gates, tests and findings
  into `evidence/review.json`; `review verify` marks it stale after any subject edit;
  `review show` prints it. Author/reviewer/model fields are recorded as self-attested, and
  `--strict` requires distinct actors and a passing verdict. The plugin and MCP expose only
  show/verify; recording stays in the CLI. `project status` adds a `Review` badge, and the
  reviewer/prover prompts and coordination/testing skills now require the record and name
  the vacuous-theorem and axiom-audit rules.
- Add requirement traceability. `design.json` acceptance criteria can name `components`,
  `arms`, `tests` and a `waiver`; components can declare `armSpecs` with acceptance ids
  and refusal/idempotency tests. `rhobuilder trace` reports `complete`, `incomplete` or
  `broken` and names dangling/ambiguous refs; `--strict` requires complete coverage.
  Scaffolded flow and arm registers carry the acceptance/tests mapping and a coverage
  block; `project status` adds a `Traceability` badge.
- Harden proof and demo honesty. A non-owed Lean obligation now has to name a real
  declaration (comment-only matches do not count), cannot be vacuous (`: True` or
  `by trivial`), and must mention a declared `leanPredicates` entry; `--strict` fails
  missing predicate linkage. The generated `make formal-check` adds `check_axioms.py`,
  which parses `#print axioms` for every claimed theorem and rejects `sorryAx` or
  unexpected axioms (`not_run` without lake). Reuse overrides may carry `evidence`, which
  the reuse report records with a SHA-256 when it is a local file; `design check --strict`
  refuses an override without evidence. `deploy plan` refuses a project marked demo by its
  manifest, provenance or design, not only `.rhobuilder.json`.
- Add the provenance spine for generated projects. `rhobuilder new` writes a
  deterministic `provenance.json` covering the design, reuse report, template, gate files,
  vendored Lean and each primitive's pinned `ORIGIN.json`. `rhobuilder provenance verify`
  recomputes the hashes; protected origin drift exits 1, generated implementation edits
  are reported as `modified`, and `--strict --source-root` re-checks external inputs.
  `rhobuilder check --record` persists `evidence/checks/<profile>.json` with gate status,
  exit code and output hash (raw output only with `--include-output`), and
  `rhobuilder project status` reports `Provenance` and `Gates (recorded)` badges and marks
  stale evidence. `provenance record --force` writes an adopted snapshot for old projects.
- Fix the launch dead end behind issue #18 and audit every user-facing surface for the
  same class. A configured-but-locked wallet no longer opens the provider modal or blocks
  the composer; provider saves show a success/next-step notice; Retry/Skip and the wallet
  step are explicit; Copy reports success/failure; the launch probe is bounded. Provider
  settings now write the pi-ai `api`/`models` and the DeepSeek key ref. The CLI refuses a
  plan with missing dependencies, fails `registry drift`/`baseline preflight` honestly,
  and prints hints in human mode; the tools stop printing human text into `--json`, stop
  reporting dry runs as "ok", and distinguish a stopped Docker daemon from a missing
  container; the plugin/MCP bridge preserves structured refusals and registry shapes.
  See [User-facing dead-end audit](docs/src/review/dead-end-audit.md).
- Make the design interview conversational: start from the author's idea in plain language,
  ask one or two questions at a time, read the design back before writing, and present reuse
  as good news rather than a blocker. The studio starter is now idea-neutral and no longer
  assumes a bookable service.
- Align the REV gateway and the studio wallet on one key: the gateway login now encrypts
  the sign-in key as a V3 keystore and hands only ciphertext to the tenant, which imports
  it with the wallet password. Tenant env carries the public address, network and explore
  URL; wallet balance uses the explore endpoint and no longer hits the exhausted testnet
  node. The duplicate `public-deployment-flags` branch is superseded by `c458a8e`.
- Ask for both local keys on first run: the model-provider API key and an encrypted REV
  deploy wallet. Add `rhobuilder wallet create|import|status|unlock|balance|fund` and
  `deploy execute --wallet --password-stdin`; the wallet is a scrypt/AES-CTR/keccak
  V3-style bundle at `.ops/wallet/wallet.json` (0600), the password is memory-only, and the
  CLI owns decryption, signing and the live gate. The studio adds a plan + confirmation
  deploy path, testnet faucet/devnet funding, and a disabled mainnet profile. See
  [Wallet and deploys](docs/src/wallet.md).
- Add supported server hosting as one user per process and `DSH_HOME`. The launcher now
  forwards DSH's `--host`, `--public-url`, `--trusted-host`, `--tls-cert` and `--tls-key`;
  `--hosted` requires an explicit per-user home and workspace, rejects wildcard binds and
  strips every declared provider key ref from the child environment. Each user enters their
  own key, stored only in their own `0600` credential store. Add a systemd template, nginx
  example, launch-token wrapper and [hosting guide](docs/src/hosting.md).
- Fix the UX red-team findings: all three work modes are always selectable; a missing
  devnet/Lean/Docker is a warning and `not_run`, not a lock; the Studio is modes-first with
  Start/Rebranch in the mode card and family/skills under Advanced. Add `devnet.py up`
  (consent-gated RNodeRust bring-up that preserves volumes) and the “Set up devnet” action,
  saved-design scaffold planning, copyable CLI handoff and the
  [UX red-team review](docs/src/review/ux-red-team.md).
- Add Vibe coding, Rholo SysDev and End-to-end work modes with live prerequisite gating,
  loud missing-tool hints, per-workspace last-mode memory, and a visible End-to-end →
  Vibe downgrade. SysDev requires Lean 4/lake, Docker and a healthy devnet; Vibe needs only
  the minimum runtime.
- Enforce Vibe demo labelling end-to-end: generated and scaffolded code carries the
  `DEMO CODE` banner, `.rhobuilder.json` records `demo`/`workMode`, `make demo-check`
  catches unlabelled files, and deploy refuses a demo project with exit 5.
- Serve the mdBook user manual and mode guide from the studio at `/docs`, with a Docs
  button, a fenced static route, a launcher build when mdBook is available, and prebuilt
  `docs/book` in the release tarball.
- Add additive sidebar surfaces: a footer readiness button, More-menu rows for readiness,
  session controls, networks and docs, and a wide-sidebar work-mode chip above New Session.
  The studio shares one readiness/catalog/summary fetch and never shows `Ready` while
  loading or failed. DSH's single-occupant expand badge and account-notification area are
  deliberately not replaced.
- Integrate the studio: one launch with provider onboarding, an always-available provider
  key dialog, session console, skill packs, planner → leads → specialists hierarchy and
  rebranch, with the full skill catalog mounted.
- Make readiness actionable, add provider key replacement and billing links, and replace
  DSH's generic `QUOTA` toast with rhobuilder provider-quota guidance.
- Use one authoritative DSH home (`--dsh-home` > `DSH_HOME` > `~/.dsh`), detect a legacy
  checkout-local `.dsh-home` without copying secrets, and restrict skill pruning to
  `rhobuilder-*` directories.
- Follow the DSH light/dark theme with label, state, link and layer tokens instead of a
  fixed ink colour.
- Correct the DSH Node requirement to 24.9+ for `0.2.2-rc.5`, report an older Node as
  `setup`, and move CI to Node 24.
- Add the vendored all-five install plans and `rcash-sdk` executor with write-ahead op
  cache, finality wait, root capture and signed Root verification.
- Add `baseline keygen|fund|plan|run|verify`, `deploy plan|execute`, `chain call`,
  `chain status` and `chain deploy-status`.
- Recover the devnet non-destructively and record a full-graph P5 pass: five verified
  roots, a verified generated app, and nine passing behavioural suites.
- Add the `bookable-service` worked example with real dispute/panel, r-cash, r-share and
  r-sure adapters.
- Add generic root/resource/`new`-cell/adapter patterns and a `.rhobuilder-contracts.json`
  install manifest for designs without a worked example; add the `payments-ledger`
  fixture and deploy it on devnet.
- Add the formal per-arm obligation gate and `formal check --strict`.
- Add the shallow `bookable-service` dispute model (`voteOnce`, provider exclusion and
  settlement conservation); the example passes `formal check --strict`.
- Add canonical `gates/` checkers with `GATES.json` hashes, `tools/gate_sync.py`, and
  generated-project `check_gates.py`; make `rhobuilder-gates` the real check orchestrator.
- Align the DSH plugin with the real CLI: `check`, `deploy plan`, `chain status`,
  `chain deploy-status`; remove the obsolete `--read-only` and `chain explore` bridge.
- Add the manual release workflow, issue/PR templates, and Cargo package metadata.
- Add the non-technical fitness review and commit its dispositions as acceptance.
- Add the branded DSH studio UI: title/favicon/wordmark, welcome hero, Rhobuilder
  dashboard, readiness/networks/primitives/examples and CLI handoff.
- Make launcher readiness honest (`setup_required`) and mount the rhobuilder persona by
  default; add `--port`, `--no-open` and `--no-ui`.
- Add the complete release tarball with registry/templates/UI/launcher and an extraction
  self-test; add CLI registry/template env defaults and live key-path containment.
- Add the studio design composer with in-memory `design validate --stdin` and a contained,
  validated `design.json` save for continuity.
- Add `project status` badges, the dashboard Project status card, the measured-evidence
  renderer and the read-only testnet preflight card.
- Add `tools/devnet.py status/start/wait/onboard`; onboarding is explicit, devnet-only and
  never creates/resets/removes a container or volume.
- Add `baseline preflight` pins/roots/funding/blocker reporting and the campaign evidence
  template; no live testnet execution.
- Add complete CLI error hints and per-kind chat prose.
- Update docs/status to the measured P5 and gated P6 state.

## 0.1.0

- Initial P0 scaffold: registry, design/reuse gate, deterministic scaffold, vendored
  `RhoApp`, DSH plugin/launcher, MCP server, docs and CI.
