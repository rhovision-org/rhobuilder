# Changelog

## Unreleased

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
