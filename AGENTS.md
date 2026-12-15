# rhobuilder operating notes

Authority order: `crates/` + `tools/` + their tests and gates > `registry/` > `docs/` >
this file. A claim in a skill or doc that contradicts a gate or a measured chain fact is
wrong.

## What this repo is

A DSH app builder for rhovision dApps on rholo. It must not reimplement the sibling
primitives. It scaffolds the standard skeleton, points the app at existing `rho:id:`
primitives, and refuses duplicate commodity primitives.

## Hard rules

- **Do not modify sibling repos.** r-cash, r-sure, r-gen, r-share, r-print and r-bridge
  are read-only references, pinned by commit. Registry drift fails loudly if a pin moves.
- **Do not redeploy an existing primitive.** The registry is the source of truth; on
  testnet/mainnet a deploy plan must reuse what is already on chain. A duplicate is
  refused unless a recorded user override names the reason.
- **Mainnet is gated.** No rhovision mainnet exists for rholo. The profile is read-only
  and refuses deploys.
- **No secrets in the tree.** Keys live in the DSH credential store under the DSH home
  (`--dsh-home` > `DSH_HOME` > `~/.dsh`), mode 600. `.devnet/`, `.testnet/`, the legacy
  `.dsh-home/` and generated manifests are ignored. Never copy credential values between
  homes; report ref names and paths only.
- **DSH is a preview.** Pin the tested version in `agents/deepseek/harness.toml`; DSH
  `0.2.2-rc.5` declares Node 24.9+, so report an older Node as setup and keep CI on Node
  24. Keep declarative DSH configuration in `tools/launch_dsh.py`; the studio host may
  register a
  session-scoped copy of a launcher-defined preset with a substituted skill root, and may
  write only the contained `.dsh/studio/...` tree. Provider user settings are written by
  the plugin through DSH's `remote.settings`/`remote.credentials` services; the launcher
  supplies declarations. The plugin registers a `shell.quota-notice` entry for `QUOTA` only
  and leaves `ACCOUNT_QUOTA` to DSH. The bottom-left More/Feedback, credits and Open
  configuration file are DSH-owned chrome; do not fork DSH to move them. Verify with
  `--dump-config` when a runtime is available. The plugin imports nothing from
  `@deepseek-ai/*`; its `spawn` is trusted host code, so keep tools narrow and never build
  a shell string from model input.
- **Credentials stay out of host responses.** The studio API returns provider declarations,
  a home-relative store path and ref names only; a key goes through the DSH credential seam
  and is never logged, returned (not even masked) or put in a URL. By default it is stored
  in the DSH credential store under the DSH home; when browser mode is explicitly enabled in
  `.credentials.yaml` (`browser: true` / `storage: browser based`), it is stored in browser
  `localStorage` and host memory only, never in the server credential file.
- **The deploy wallet is encrypted and local.** It lives at
  `<workspace>/.ops/wallet/wallet.json` (0600) as a scrypt/AES-CTR/keccak V3-style bundle;
  the plaintext key is never written. The password stays only in the host process memory,
  is passed to the fixed CLI on stdin and is never logged, returned, put in a URL or
  persisted. The host never decrypts the key; the CLI owns signing and the live gate.
  Deploy requires a plan and a separate confirmation. See `docs/src/wallet.md`.
- **A hosted deployment is one user per process and `DSH_HOME`.** `--hosted` requires
  explicit `--dsh-home` and `--workspace`, removes every declared provider key ref from
  the child environment, and never inspects another user's home. Never run two users under
  one Unix account or share a home. See `docs/src/hosting.md`.
- **Work modes are gated, not cosmetic.** Vibe needs only the core runtime and labels all
  code `DEMO CODE`; SysDev and End-to-end require Lean 4/lake, Docker and a healthy devnet.
  The host refuses an unavailable SysDev with `409` and may downgrade End-to-end to Vibe
  only with a visible `requestedMode`/`downgraded`/`missing` result. The last requested mode
  is stored in `.dsh/studio/preferences.json`; never put a key or prompt there.
- **A demo project cannot deploy.** `.rhobuilder.json` carries `demo`/`workMode`, every
  code file carries the banner, `make demo-check` enforces it, and `deploy plan`/`deploy
  execute` return `DemoProject`/5. The marker is a guardrail, not a proof; do not present a
  demo as verified.
- **The manual is served at `/docs`.** The route is admission-fenced and path-contained;
  the launcher builds `docs/book` when mdBook is available, and the release tarball ships
  the built book. Do not make it a public unauthenticated file server.
- **Skills are selected, not accumulated.** `skills.toml` is the catalog and the pack
  source; a session exports only its active set. Critical rules stay inline in `SKILL.md`;
  `references/` are not auto-read, so name the files to read.
- **Honest labels.** `scaffold` < `implemented` < `tested`; `proved-model` is not a
  refinement proof. Never claim a suite ran when it did not; a harness that cannot reach a
  healthy node exits `not_run` (2), never 0.

## Rholang/rholo pitfalls to keep in the builder

One linear state cell per entity, consumed and reposted exactly once. Peeks are hints.
`select` is forbidden. Node deploy cap 64 KiB; client budget 56 KiB. Deploys are atomic;
blocks are sequential. No timers; block heights only. `*x` sends a name, `@x` sends data.
After value moves, `1/0` rolls back. `explore-deploy` has no block context. Deploy lifespan
is 50 blocks. Finality = finalized + processedWithSuccess + `(true, …)`.

## Commands

```sh
make check          # rust + plugin + launcher + docs + package layout
make dsh-check      # read-only DSH preflight
python3 tools/launch_dsh.py --check --work-mode vibe|sysdev|end-to-end --json
make registry-check # P1
make scaffold-e2e   # P2
make formal-check   # P4
```

## Repo hygiene

Work on `main`. Do not create branches, push, or create the GitHub repo without an
explicit request. Commit as `patrickmockridge <patrickmockridge@gmail.com>`. `rhobuilder`
is its own git repository nested inside the home checkout; do not operate on the parent.
