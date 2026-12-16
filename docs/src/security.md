# Security model

`rhobuilder` treats signing, funding and key material as the sensitive boundary. Planning,
validation, reading and evidence collection are safe by default; live execution is
explicit and gated.

Report vulnerabilities privately to the maintainer in `CITATION.cff` or through a GitHub
security advisory. Do not include key material, funded addresses or live deploy bodies in a
public issue. The root [SECURITY.md](https://github.com/rhovision-org/rhobuilder/blob/main/SECURITY.md)
is canonical.

## Threat model

The assets are signing keys, funded accounts and the integrity of the primitive graph.
The main risks are:

- a model or UI tricked into signing/funding;
- a duplicate commodity primitive creating a second root;
- a key copied, printed or committed;
- a mainnet/testnet deploy executed without approval;
- a sibling repository or vendored term tampered with;
- a test or evidence record misread as a live verification.

## Boundaries

| Surface | May do | Must not do |
|---|---|---|
| CLI | Validate, plan, keygen, fund/execute under gates, read chain, write manifests | Print secrets; deploy mainnet; skip confirmation on live networks |
| Studio UI | Read local data, validate a draft, write one validated `design.json`, write a contained session skill root and last-mode preference, write provider settings through DSH, connect an injected EIP-1193 wallet read-only (identity, balance, faucet), manage an encrypted local deploy wallet, request the configured faucet and run a confirmed `deploy execute --wallet` through the CLI gate, clear this browser's DSH cookie on an explicit sign-out | Hold a plaintext key, sign directly (including asking an extension to sign a deploy, challenge or transaction), transfer REV, apply a scaffold, bypass the deploy plan/confirmation, rotate the launch token or sign out another browser |
| DSH plugin | Eight CLI-backed read/plan tools; scaffold apply only with `confirm` | Expose a signed deploy or `chain call` |
| MCP server | Read/plan subset | Apply, sign, write keys or mutate the registry |
| Executor | Adopt or deploy pinned terms in dependency order | Edit a sibling repo; redeploy a duplicate primitive |

## Keys

- CLI signing/funding keystores stay under the working directory, mode 0600, gitignored and
  untracked. `--keys`/baseline keygen files are plaintext JSON for disposable devnet/testnet
  work and are never used as interactive provider credentials.
- The deploy wallet is a password-encrypted V3-style bundle at
  `<workspace>/.ops/wallet/wallet.json`, mode 0600. The plaintext key is never written; the
  public deployer address is stored beside the ciphertext. The wallet password exists only
  transiently in the browser input, studio host memory and the fixed CLI child; it is never
  logged, returned, placed in a URL or persisted. The host passes it to the CLI on stdin and
  never decrypts the key. Memory zeroization is best effort. See [Wallet and deploys](wallet.md).
- A read-only EIP-1193 connection is allowed: the studio calls `eth_requestAccounts`,
  derives the matching REV address, reads the balance and requests the testnet faucet. It
  never asks the extension to sign a deploy, a challenge or a transaction. Deploy signing
  remains CLI-only, because MetaMask/Brave produce EIP-191/712 signatures rather than
  rholo's DER-over-BLAKE2b D-1 signature.
- An explicit, user-initiated `wallet export-keystore` may return the deployer key's
  standard V3 ciphertext (encrypted with the wallet password) with `no-store`; it is never
  logged, never included in general wallet state, and the host never decrypts the key.
- Interactive provider model keys are **memory-only** in the trusted studio process. They
  are entered through the password field and never written to `.credentials.yaml`, any
  other file, browser storage, a URL, logs or child environments. Restart, lock or leaving
  the studio requires re-entry. See [User key security](key-security.md).
- A hosted deployment is one user per process and `DSH_HOME`, with provider keys held in
  that process memory only. Hosted mode removes every declared provider key ref from the
  child environment, so a server-wide key cannot serve every user. Private single-user
  hosting uses one launch-token process per person; public hosting layers an OAuth control
  plane over one isolated instance per account (see [Hosting on a server](hosting.md) and
  [Public multi-user hosting](public-hosting.md)). There is never a shared multi-tenant
  DSH process.
- In public mode the OAuth control plane holds the signed `rb_public_session` cookie and
  injects the per-user DSH auth cookie server-side; the browser never receives the DSH
  launch token or cookie. The control plane validates Host/Origin, admits verified Google/GitHub
  identities (creating an account automatically on first sign-in), and checks OAuth
  state/PKCE, subject/email conflicts, account status and client credentials. Proxy request
  bodies transit the control plane in memory but are never persisted or logged; OAuth
  client secrets and the session secret are owner-only server files (or 0600 config
  inline data), not environment-file fallbacks, and never sent to the browser.
- No command prints, logs or serialises a secret; `baseline keygen` prints only public
  addresses.
- Live key loads are contained under the working directory. Devnet-named keys are refused
  on live networks; the published devnet deployer secret is refused everywhere.
- Never paste a key into chat or a design file.

## Browser session and sign-out

DSH's browser admission cookie (`dsh-auth-*`) is HttpOnly, host-bound and signed. Rhobuilder
adds an explicit **Sign out of this browser** action: the host clears only the `dsh-auth-*`
names presented by that request and answers either a signed-out dialog (an explicit JSON
request) or the static signed-out page (the no-JS form fallback). It never reads or returns
the cookie value, never rotates the launch token, and never stops the studio. Other browsers
and a browser holding another valid cookie are unaffected; a DSH cookie can last up to 30
days. Restarting the studio rotates the launch-token URL but does not expire cookies already
held. The cached conversation remains rendered until the tab is reloaded, closed, or **Stay
signed out** is chosen. In public mode the sign-out route clears the control-plane session
instead of only a DSH cookie, so the next request returns to the OAuth login page.

**Sign in again** on a local studio accepts the launcher's token link. The input is masked
and the link is a bearer credential: it must be an http(s) URL for the same origin with one
non-empty `token` parameter. It is preflighted so a stale token fails in place, is never
stored, logged or echoed, and is sent only to this studio (the fetch uses
`credentials: same-origin`, `referrerPolicy: no-referrer`). A private-hosted studio links
to its account page when configured; a public studio links to the control plane's `/login`
page. The sign-out route is same-origin and the DSH cookie is
`SameSite=Strict`; the host still enforces its Host/Origin fence and rejects a foreign
origin. The health route returns only public lifecycle facts (hosted flag, public/account
URLs, idle window); no key, token, home path or wallet value is included.

## Network gates

- **Mainnet** is unavailable. `registry activation --network mainnet` recomputes the
  eight-prerequisite checklist from files without any HTTP; every write path returns
  `MainnetRefused` with the unmet names. A profile flip is a separate reviewed commit and
  `registry-check` rejects a premature one.
- **Testnet** read-only operations need no key. The signed path signs Rholo's D-1
<!-- spec:PR-GENESIS -->
  genesis-bound preimage, pins the trusted `networkId`/`shardId`/`genesis` from the
  registry and refuses a missing or mismatched identity before any signed bytes leave the
  client. Live writes still need an approved campaign for that identity and window,
  `--allow-live`, a funded key and a `--confirm` token binding `network`, `networkId`,
  `genesis` and the plan digest. `--legacy-signing` is devnet-only.
- Root verification requires finalized success and records the deploy id, block
  hash/number, scheme and genesis. A root or manifest bound to a previous genesis is
  ignored; a release/install disagreement is `RootConflict`.
- **Devnet** onboarding is CLI-only and explicit (`devnet.py onboard --execute`). `devnet.py
  up --execute --consent local-devnet` may recreate a broken devnet from RNodeRust; it
  removes stopped containers, preserves volumes, and never deploys, signs or funds.
  `--fresh` (which discards volumes) is never automatic.
- The executor adopts a resolvable root and never deploys a second copy of a primitive. A
  partial install stops; the write-ahead op cache is preserved.

## Studio write boundary

The composer validates in memory through `design validate --stdin`. A successful save
writes only `design.json` under `designs/` or an existing project with a
`.rhobuilder.json` marker. Absolute paths, `..`, symlink escapes and non-project
directories are refused; writes are atomic and overwrite needs confirmation.

The Studio panel may materialize the active skill set under
`.dsh/studio/sessions/<token>/skills` (or the shared `.dsh/skills` fallback). The token is
validated against `^[a-z0-9][a-z0-9-]{0,63}$`, the root is checked against the studio
directory, and only `*/SKILL.md` directories inside that root are pruned. It also writes
the last requested mode to `.dsh/studio/preferences.json`; no key, prompt or code is stored
there. No code, scaffold, key or deploy write exists. The host never returns secrets,
keystores or environment values.

The `/docs` route serves the built mdBook behind the same browser-token admission fence. It
accepts GET/HEAD, redirects `/docs` to `/docs/`, rejects NUL/backslash/`..` paths and
symlink escapes, and returns a build hint when `docs/book` is missing. Docs contain no
secrets; the fence keeps the manual on the same loopback/token boundary as the studio.

A demo project is marked `"demo": true` and every code file carries `DEMO CODE`;
`make demo-check` catches an unlabelled file, and `deploy plan`/`deploy execute` refuse the
project with exit 5. This is a guardrail, not a security control: a model that writes
outside the project or removes the marker can bypass it. Remove the marker only after
SysDev/End-to-end verification. See [Studio tour](ui.md) and
[Studio contract](studio-spec.md).

## Provider credentials

Interactive model-provider keys are held only in the studio process memory through the
DSH credential seam. The studio API returns provider declarations only (label, route,
endpoint, model list, billing and docs URLs, and the credential ref name) and configured
state; it never returns the key, an environment value or a masked preview. The key input is
a password field, is cleared on success, and is never logged, placed in a URL, persisted in
browser storage or written to a key file. A missing key is a setup state, not a failed
check.

The same setup dialog is always reachable from **Studio → Providers**, the readiness card
and **Rhobuilder settings**, so a key can be replaced after first run. Billing links are
plain external `https://` links supplied by `harness.toml`; they carry no ref, key, token or
user identifier. The quota notice explains a provider-account limit and never reads the
key. The default `~/.dsh` home is shared with other DSH sessions; the launcher writes only
the rhobuilder skill set there and never copies credential values between homes.

## Integrity

- Sibling repos are read with `git show` only; rhobuilder never edits them.
- Vendored terms and `RhoApp` are pinned and hash-checked.
- `GATES.json` is a drift record, not a signature; a deliberate edit is still possible.
- Evidence is a record, not authority; `baseline verify --deep` re-resolves roots.

## Read next

- [Public testnet](baseline.md) — approval checkpoints and blockers.
- [Architecture](architecture.md) — trust boundaries.
- [Troubleshooting](troubleshooting.md) — key and live-gate errors.

## State ownership

[The state model](state-model.md) names the owner, lifetime and reset rule for authoritative
state. In public mode a sign-out stops the user's instance when their last session ends, and
control-plane startup stops units left by a previous process; both actions clear the cached
DSH auth cookie and the in-memory wallet unlock. The wallet unlock is held as a leased
capability and is zeroed only after in-flight CLI leases drain.

## Auth observations and identity epochs

[The auth process model](auth-process-model.md) defines what a browser may observe and how
authentication crosses process boundaries. DSH's raw auth text is never a browser-visible
body: entry routes and the public proxy replace every upstream 401 with an actionable
sign-in result. Registry identities carry a monotonic epoch that sessions and instance
records must match, so removing/re-adding or disabling a user cannot reveal an older
instance, cookie or wallet session. See [the auth red-team audit](auth-red-team-audit.md)
for the findings and tests that enforce this.
