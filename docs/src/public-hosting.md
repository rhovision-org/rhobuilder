# Public multi-user hosting

Public mode serves one OAuth-protected origin where several people can use the studio at
the same time with different provider keys. It is a distinct environment from
[local and private single-user hosting](hosting.md).

## Why one instance per user

DSH 0.2.2-rc.5 is single-owner per process: one credential seam
(credential seam), one launch token, one admitted browser principal and one
workspace. The studio host mirrors that with a process-global deploy wallet session, one
workspace and shared caches. Two people sharing one process would share a provider key, an
unlocked wallet address, saved designs and session-preset tokens.

Public mode therefore starts **one isolated DSH instance per authenticated account** behind
a single origin. The browser still sees one SPA; the control plane hides the per-account
processes.

```text
browser --https--> nginx/Caddy (TLS, Host and WebSocket preserved)
                        |
                        v
             rhobuilder-public control plane (127.0.0.1:3090)
             /login, /oauth/<provider>/*, /starting, /starting/retry, /logout, /healthz
             /admin, /rhobuilder/api/admin/* (server-owner moderation, launch settings and feedback)
             /feedback-api/* (public feedback form; no session)
             signed rb_public_session cookie backed by SQLite sessions
             accounts: OAuth identity -> account id, port, status
             starts/stops instances and holds the DSH auth cookie server-side
                        |
                        v
     rhobuilder-public-instance@<account>.service  (one per account)
       launch_dsh.py --hosted --environment public
       DynamicUser=yes, private systemd StateDirectory (0700)
       loopback port, systemd sandbox, resource limits
       provider key -> process memory only (interactive; never on disk/browser storage)
       wallet -> <workspace>/.ops/wallet/wallet.json (0600)
```

The control plane never reads provider API keys or wallet passwords. OAuth sign-in and the
model-provider key are independent paths: signing in with GitHub or Google does not provide
a model key, and each user enters their own key in the Studio provider dialog.

## Environments and entry points

| Environment | Entry point | Sign-in | Key store | Isolation |
|---|---|---|---|---|
| `local` | `./launch-local.sh` | launch-token link on loopback | launcher's DSH home | one process on your machine |
| `private-hosted` | `tools/launch_dsh.py --hosted` / per-user systemd unit | launch-token link behind the proxy | that user's `~/.dsh` | one Unix user, one process |
| `public` | `sudo ./deploy-public.sh` (from `/opt/rhobuilder`) | Google/GitHub OAuth at the control plane | each account's private systemd state | one dynamic UID + one systemd unit per account |

<!-- spec:IF-PUBLIC-DEPLOY -->
`./launch-local.sh` is only for a studio on this machine. `./deploy-public.sh` is only for
a prepared public server: it installs/updates the systemd units and helper, validates the
config and secret-file modes, migrates legacy accounts, enables and restarts
`rhobuilder-public`, and checks `/healthz`. It never runs a studio in the foreground. The
`rhobuilder-public.service` unit runs the internal
`deploy/public-hosting/run-control-plane.sh`; the old top-level
`launch-rhobuilder-public.sh` name is only a compatibility shim for units installed before
this split and is not an operator entry point.

Runtime environment values set by the launcher or control plane:

| Variable | Set by | Meaning |
|---|---|---|
| `RHOBUILDER_ENVIRONMENT` | launcher; control plane | `local`, `private-hosted` or `public`; reported by the studio API |
| `RHOBUILDER_HOSTED` | hosted launch | `1` in private/public hosted instances |
| `RHOBUILDER_PUBLIC_INSTANCE` | public instance unit | `1`; required for `--environment public` |
| `RHOBUILDER_PUBLIC_URL` / `--public-url` | unit/config | public origin advertised to DSH and the studio |
| `RHOBUILDER_TRUSTED_HOST` / `--trusted-host` | unit/config | public authority accepted by DSH's Host fence |
| `RHOBUILDER_PUBLIC_USER` | unit env file | non-secret sanitized display label shown in Studio settings |
| `RHOBUILDER_IDLE_MINUTES` | unit env file | idle stop hint shown in hosted copy |
| `RHOBUILDER_PORT` | unit env file | account's loopback port |
| `STATE_DIRECTORY` | systemd (`StateDirectory=`) | account-private `.dsh`, workspace, caches and launch URL |
| `RHOBUILDER_PUBLIC_ALLOW_HTTP=1` | local testing only | allows an `http://` public URL in the launch check |

## Sign-in and accounts

- `/` without a control-plane session redirects to `/login`; API requests receive `401`
  with `code: "signed-out"` and `accountUrl: "<public origin>/login"`. An unauthenticated
  request that reaches an account instance directly renders the studio's branded **Sign in
  required** page with a link to `/login` instead of a raw DSH error.
- `/login` offers the configured providers (GitHub and/or Google). OAuth uses
  authorization-code + PKCE, a signed, short-lived state cookie (`Path=/oauth`) and a
  one-use server-side state record.
<!-- spec:IF-OAUTH-IDENTITY -->
- A verified email from GitHub or Google is sufficient to sign in. On first sign-in the
  control plane creates a normal account automatically, allocates a loopback port, writes
  the account's non-secret runtime config and issues a session; there is no invitation or
  administrator approval step. The provider subject is the stable identity anchor, so a
  returning account is matched by `(provider, subject)` even after changing its verified
  email. A different provider subject cannot take over an email already bound to another
  account (`identity_conflict`), a disabled account is refused, and `allowedDomains` remains
  an optional admission policy (empty by default).
- After a successful callback the browser goes to `/starting?next=<target>` instead of
  waiting on a held `/` request. That authenticated interstitial answers immediately with a
  branded "Starting your isolated studio…" page and asks the instance manager to prepare
  the account's instance without taking a lease (`prepare` is one-shot, deduplicated per
  account/epoch, and cancelled by sign-out). It polls `GET /rhobuilder/api/instance/status`,
  an authenticated JSON endpoint returning
  `{schema:"rhobuilder.instance-status/v1", ok, phase, hint, retryable}` with `phase` one of
  `starting`, `ready` or `error`. On `ready` the page redirects to the sanitized local
  `next` target; on `error` it shows the safe static hint and a **Try again** form posting
  to `/starting/retry` (same-origin checked, then a fresh prepared attempt). Start failures
  and `startTimeoutMs` timeouts are retained as error status until that explicit retry;
  polling never auto-retries. The page's script and same-origin status fetch are allowed by
  a per-response CSP nonce plus `connect-src 'self'`; the page never contains launch URLs,
  instance ports, unit names, cookies or raw controller errors. Readiness is not a
  reservation: the final `/` request still goes through the normal `acquire` and proxy
  path, and existing start timeout, `maxActive` and idle-stop rules still apply.
- `startingInterstitial` (default `true`) is the launch-config default for that flow. The
  server owner can also override it at runtime from `/admin` (or with
  `admin.mjs setting set startingInterstitial <true|false>`); when the effective value is
  `false`, an OAuth callback redirects straight to the sanitized `next` target and
  `/starting` plus `/starting/retry` redirect to it without preparing an instance. The
  authenticated status endpoint remains available. Resetting the runtime override restores
  the `public.json` default.
- Accounts and sessions are stored in a 0600 SQLite database in the control-plane state
  directory. Session cookies are signed, `HttpOnly`, `SameSite=Lax`, and `Secure` on HTTPS;
  sessions survive a control-plane restart, and disable/enable or removal increments the
  account epoch so older sessions are rejected.
- The control plane exchanges the user's per-instance launch token server-side and keeps
  the DSH `dsh-auth-*` cookie in memory. The browser never sees the launch token or the DSH
  cookie. On an upstream `401`, the control plane re-reads the launch URL and retries once.
- The studio's sign-out route is intercepted in public mode and clears the control-plane
  session; `/logout` does the same for the login page. Signing out removes only that browser
  session. When the account's last live session ends (by sign-out or expiry), the control
  plane stops their DSH instance, which clears its cached auth cookie and its in-memory
  wallet unlock. Other tabs or devices keep the instance running.

## Server-owner admin

The person who owns the server gets in-app admin rights from `public.json` only:

- `adminEmails` matches the account's verified email case-insensitively; `adminSubjects`
  matches stable `provider:subject` values (`github:...` or `google:...`). An account is an
  admin when either list matches. Empty lists mean nobody is admin; rights are derived per
  request and are never stored on accounts or editable in-app.
- `/admin` is a session-gated HTML page (no inline script) for listed accounts and launch
  settings. The JSON API provides `GET /rhobuilder/api/admin/accounts`,
  `POST /rhobuilder/api/admin/accounts/disable`, `/enable`, `/remove`,
  `GET /rhobuilder/api/admin/settings` and `POST /rhobuilder/api/admin/settings`.
- Signed-out requests go to `/login?next=%2Fadmin` (page) or receive `401` JSON (API).
  Signed-in non-admins receive `403`. Every POST requires the session and a matching
  `Origin`; bodies are small, type-checked JSON or form data.
- Moderation mirrors `admin.mjs`: disable marks the account disabled (bumping its epoch so
  existing sessions are rejected) and stops its instance; enable reactivates it; remove
  deletes the account record and sessions, stops the instance and retains systemd-managed
  state for operator review. An admin cannot disable or remove their own account (`409`).
- Runtime launch settings (currently `startingInterstitial`) are stored as allowlisted
  boolean overrides in the account database (`settings` table), resolved on every request
  before the config default. The admin page shows the effective value and whether it comes
  from a runtime override or the config default, and can reset the override. Admin
  moderation and setting changes are logged to the control-plane journal with actor and
  target ids, never secrets. The root CLI fallback is
  `admin.mjs setting get|set|reset startingInterstitial`.

## Feedback inbox

The [feedback form](feedback.html) posts to `/feedback-api/` on the control plane, which
stores messages in the account database (`feedback` table). There is nothing extra to
install and no secret to configure.

- `/admin` lists messages, unread first, with **Mark as read**, **Delete** and a reply link
  that opens the admin's own mail program. The JSON API is
  `GET /rhobuilder/api/admin/feedback` and `POST /rhobuilder/api/admin/feedback/read` or
  `/remove`.
- An admin who signs in while messages are unread first sees how many are waiting, with
  links to read them or continue to the studio. A browser that is still signed in does not
  see this; check `/admin`.
- Sending needs no account, so each message needs a solved proof of work and is limited to
  5,000 characters. Limits are 5 messages an hour per address, 60 an hour in total and
  2,000 stored. A full inbox refuses new messages until an admin deletes some.
- Local and private-hosted studios have one user and no control plane, so they have no inbox
  and no sign-in notice. Their form sends to the rhobuilder team's inbox at
  `build.rholo.org`, as every copy of the form does. Without a connection it offers a
  pre-filled email. To collect feedback on your own public server instead, change the
  `feedback-endpoint` tag in `docs/src/feedback.html` before building the docs.
- Messages hold the sender's name and email address and are kept until an admin deletes
  them. They are included in backups of `accounts.sqlite3` and never written to the logs.

The server sends no email. That would need a mailbox login on a public host, many hosting
providers block outgoing mail ports by default, and undelivered mail is lost without
anyone noticing. Running a mail server adds DNS, spam and abuse work for one form.

## Configuration and secrets

`/etc/rhobuilder/public.json` (see `deploy/public-hosting/public.json.example`) holds:

- `publicUrl` (one origin, no path prefix; HTTPS required for a public server),
- `listen` (loopback only, default `127.0.0.1:3090`),
- `stateDir`, `accountsFile` (default `<stateDir>/accounts.sqlite3`) and
  `instance.runtimeEnvDir` (default `<stateDir>/accounts`),
- `sessionSecretFile` and per-provider `clientSecretFile` paths,
- `idleMinutes`, `maxActive`, `startTimeoutMs`, `portRange`, `allowedDomains`,
- `startingInterstitial` (boolean, default `true`),
- `adminEmails` (array of verified account emails) and `adminSubjects` (array of
  `provider:subject` strings) naming the server owner(s)/admins; both default to `[]`,
- `oauth.github` / `oauth.google` client ids and endpoints,
- `instance.helper` (default `["/usr/bin/sudo","-n","/usr/local/libexec/rhobuilder-instancectl"]`).

The legacy `usersFile`, `homeRoot` and `instance.privateStateRoot` keys are only read for
one-time migration of pre-existing accounts on upgrade.

Generate secrets with mode 0600, for example:

```sh
sudo sh -c 'openssl rand -hex 32 > /etc/rhobuilder/public-session-secret'
sudo chmod 0600 /etc/rhobuilder/public-session-secret
```

<!-- spec:IF-PUBLIC-CONFIG -->
The launch check refuses group/world-readable secret files and, for a real server, a
non-HTTPS `publicUrl`. Inline secrets in the config are accepted only when the config file
itself is 0600. Environment-file fallbacks are not accepted for either secret. OAuth
client secrets and the session secret never reach the browser, logs or another user.

## Install and accounts

1. Build the CLI in the checkout (`cargo build --release -p rhobuilder-cli`) and install the
   checkout at `/opt/rhobuilder`.
2. Write `/etc/rhobuilder/public.json` and the 0600 secret files; register the OAuth apps
   with callbacks `https://<host>/oauth/github/callback` and
   `https://<host>/oauth/google/callback`.
3. Deploy from the checkout at `/opt/rhobuilder`:
   ```sh
   sudo ./deploy-public.sh --check
   sudo ./deploy-public.sh
   ```
   <!-- spec:IF-PUBLIC-INSTALL -->
   The deploy command creates the `rhobuilder-public` service user and directories,
   installs the root-owned `rhobuilder-instancectl` helper, sudoers allowlist and both
   systemd units via `deploy/public-hosting/install.sh`, re-validates the config, runs the
   idempotent legacy-account migration, and enables, restarts and health-checks
   `rhobuilder-public`. <!-- spec:IF-HEALTH-WAIT --> It is also the upgrade path.
4. Install the TLS proxy from `deploy/public-hosting/nginx.conf.example`. Only 443 is
   public; the control plane and all instances bind loopback.
5. Users sign in directly with GitHub or Google; no provisioning command is required.
   Operators can moderate existing accounts:
   ```sh
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json account list
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json account disable <id>
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json account enable <id>
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json account remove <id>
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json setting get startingInterstitial
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json setting set startingInterstitial false
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json setting reset startingInterstitial
   ```
   `disable` blocks future sign-in and revokes sessions; `remove` deletes the account record
   and sessions, but the same verified provider identity can sign up again unless it is
   disabled or the server policy (`allowedDomains`) excludes it. Systemd-managed state is
   retained on removal for explicit operator review.

<!-- spec:IF-ADMIN-PROVISION -->
The per-account runtime env file holds only the loopback port, public URL, trusted host,
idle minutes and a sanitized label. It never contains a provider API key, wallet password
or OAuth secret. The account database holds identity/account metadata, session hashes and
allowlisted runtime launch-setting overrides, never provider keys or wallet passwords.

## Upgrade and migration

On first deploy after the normal-signup release, `migrate.mjs` reads a legacy
`users.json` (if present), imports every account with its id, provider, subject, email,
port, disabled status and epoch into the SQLite database, and copies each legacy `.dsh`,
workspace and state directory into the account's new systemd state root. It backs up the
legacy registry as `users.json.pre-open-signup.bak` and leaves the old files in place for
rollback; it is idempotent and skips already-migrated records. No invite list is consulted
after migration.

## Lifecycle and limits

- An instance starts on the account's first request (including the `/starting` page or
  status endpoint, which prepare it without a lease) or, after the interstitial reports
  ready, on the proxied `/` request. Starting waits for the unit to publish its launch URL
  and accept loopback connections, exchanges the token for a DSH cookie, and fails closed
  (502) if the URL or cookie does not appear within `startTimeoutMs`.
- After `idleMinutes` with no HTTP or WebSocket activity, the instance is stopped. An open
  WebSocket keeps it warm. `maxActive` evicts the oldest idle instance; if every active
  instance has a live connection, a new user receives a 503 busy response.
- A WebSocket upgrade requires a valid control-plane session and a matching `Origin`; it
  is proxied to the same account's instance as HTTP.
- Each instance runs under a distinct systemd dynamic/non-login UID with a private
  `StateDirectory=rhobuilder-instance-<account>` (0700), `ProtectSystem=strict`,
  `ProtectHome=read-only`, `NoNewPrivileges`, no capabilities, `MemoryMax=1500M`,
  `TasksMax=256` and `CPUQuota=100%`. Another account's DSH process, workspace, wallet and
  in-memory provider keys are not visible or shared.
- Restarting the control plane leaves durable sessions in the account database, stops any
  units left by the previous process before opening the listener, and clears cached DSH
  cookies. The next authenticated request starts a fresh instance and re-exchanges its
  launch URL. Launch URLs are fresh per start: the launcher removes the previous URL and
  writes its own atomically at 0600, and the control plane rejects a URL that did not
  change or whose host is neither the configured public authority nor a loopback address
  on the account's allocated port.

## Operations

- **Logs:** `journalctl -u rhobuilder-public` for sign-in and routing;
  `journalctl -u 'rhobuilder-public-instance@<account>'` for one studio.
- **Backups:** back up `/var/lib/rhobuilder-public/accounts.sqlite3` and each account's
  systemd state directory (`.dsh`, workspace, including the encrypted wallet and saved
  designs). Interactive provider keys are memory-only and are not in `.dsh` backups.
- **Upgrades:** update `/opt/rhobuilder`, rebuild the CLI, then run `sudo ./deploy-public.sh`
  to reinstall/restart, run migration and health-check the control plane; restart per-account
  units as needed. Re-run `npm --prefix deploy/public-hosting test` when DSH is upgraded;
  the launch-token/cookie adapter is isolated in
  `deploy/public-hosting/src/instances.mjs` and fails closed if the DSH flow changes.
- **Recovery:** if a unit fails, inspect its status and journal. The control plane returns
  a clear 502/503; an account's saved designs, wallet and key store remain in its private
  state directory.
- **Account moderation:** owners named by `adminEmails`/`adminSubjects` can use `/admin`
  or the `admin` API from the browser; the root CLI remains `admin.mjs account
  disable|enable|remove <id>` and `admin.mjs setting get|set|reset <key>`. Disabling stops
  and revokes the account; removing keeps the systemd-managed state unless an operator
  deletes it.

## Security boundary

- OAuth authenticates the person and creates the account; each account still brings its own
  model-provider key and deploy wallet. OAuth client secrets and the control-plane session
  secret are server-only.
- Every account has a distinct systemd dynamic UID, private 0700 state directory,
  memory-only interactive provider keys and a separate unit; the control plane is
  unprivileged and does not persist or log provider keys or wallet passwords. Request bodies
  transit its memory while proxied. There is never a shared multi-tenant DSH process.
- DSH credential records and per-account wallet files remain at rest inside the account's
  state directory; provider keys are not stored there for interactive sessions. Root or raw
  disk access can read remaining DSH records and the encrypted wallet ciphertext; the wallet
  password is not stored.
- The control plane validates `Host` and `Origin`; state-changing requests require a
  matching `Origin`. DSH independently enforces its own Host/Origin fence. Proxying strips
  the control-plane cookie and never forwards DSH `Set-Cookie` headers to the browser.
<!-- spec:IF-INSTANCECTL -->
- The root helper accepts only `start`, `stop`, `status` and `url` for validated account
  ids with a runtime env file. It never creates accounts or Unix users, never accepts paths
  from the control plane, and reads launch URLs only from the fixed systemd private state
  path. User input never becomes a shell argument or unit name.

## Tests and CI

- The offline public-hosting suite has `89` tests.
- The offline public-hosting suite covers normal GitHub/Google signup, account isolation,
  subject binding, session durability, disabled/unverified/conflicting identities,
  migration, moderation, config/secret validation and artifact contracts, plus the
  post-login starting interstitial, instance-status phases, no-lease preparation, retained
  failure/timeout status, explicit retry, sign-out cancellation of a pending start,
  config-derived owner admin identity, admin moderation endpoints, bounded admin request
  bodies, persistent runtime launch settings with immediate effect/reset, and the
  `startingInterstitial` config toggle.
- `make public-host-test` runs the unit tests, the process-level launcher/control-plane test,
  the signup integration test, the artifact contract test, the instance-helper tests, Node
  syntax checks and shell syntax checks. The offline `public-hosting` GitHub Actions job
  runs this target through `make public-host-ci`.
- `make state-check` (alias `auth-check`) validates the [state model](state-model.md) and
  [auth process model](auth-process-model.md) against their registry, runs the bounded
  auth-trace model, and runs the lifecycle, launch-artifact and wallet-secret concurrency
  tests. It is part of `make check` and the `public-hosting` CI job.
- The real public-hosting smoke also checks the real DSH browser entry routes
  (`/`, `/index.html`, token redirects, bad token, the `dsh-auth-*` cookie contract and an
  untrusted Host) and, when Chromium/Chrome is available (required in CI), loads the
  unauthenticated/bad-token pages in a headless browser and asserts the visible sign-in
  page without the raw DSH error text.
- `make public-host-artifacts-check` validates systemd units (`systemd-analyze verify`),
  the nginx example (`nginx -t`), sudoers (`visudo -cf`), shell scripts (`shellcheck`) and the
  launcher `--check`/error paths. Missing local tools are reported as skipped; CI sets
  `RHOBUILDER_REQUIRE_ARTIFACT_TOOLS=1` so missing tools fail.
