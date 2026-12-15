# Public multi-user hosting

Public mode serves one OAuth-protected origin where multiple people use the studio at the
same time with different provider keys. It is a distinct environment from
[local and private single-user hosting](hosting.md).

## Why one instance per user

DSH 0.2.2-rc.5 is single-owner per process: one credential seam
(credential seam), one launch token, one admitted browser principal and one
workspace. The studio host mirrors that with a process-global deploy wallet session, one
workspace and shared caches. Two people sharing one process would share a provider key, an
unlocked wallet address, saved designs and session-preset tokens.

Public mode therefore starts **one isolated DSH instance per authenticated user** behind a
single origin. The browser still sees one SPA; the control plane hides the per-user
processes.

```text
browser --https--> nginx/Caddy (TLS, Host and WebSocket preserved)
                        |
                        v
             rhobuilder-public control plane (127.0.0.1:3090)
             /login, /oauth/<provider>/*, /logout, /healthz
             signed rb_public_session cookie
             registry: OAuth identity -> unix user, port, private dirs
             starts/stops instances and holds the DSH auth cookie server-side
                        |
                        v
     rhobuilder-public-instance@<user>.service  (one per user)
       launch_dsh.py --hosted --environment public
       User=<user>, 0700 DSH_HOME + workspace, loopback port
       provider key -> process memory only (interactive; never on disk/browser storage)
       wallet -> <workspace>/.ops/wallet/wallet.json (0600)
       systemd sandbox, resource limits, no server-wide provider keys
```

The control plane never reads provider API keys or wallet passwords. OAuth sign-in and the
model-provider key are independent paths: signing in with GitHub or Google does not provide
a model key, and each user enters their own key in the Studio provider dialog.

## Environments and entry points

| Environment | Entry point | Sign-in | Key store | Isolation |
|---|---|---|---|---|
| `local` | `./launch-local.sh` | launch-token link on loopback | launcher's DSH home | one process on your machine |
| `private-hosted` | `tools/launch_dsh.py --hosted` / per-user systemd unit | launch-token link behind the proxy | that user's `~/.dsh` | one Unix user, one process |
| `public` | `sudo ./deploy-public.sh` (from `/opt/rhobuilder`) | OAuth at the control plane | each user's private `~/.dsh` | one Unix user + one systemd unit per user |

<!-- spec:IF-PUBLIC-DEPLOY -->
`./launch-local.sh` is only for a studio on this machine. `./deploy-public.sh` is only for
a prepared public server: it installs/updates the systemd units and helper, validates the
config and secret-file modes, enables and restarts `rhobuilder-public`, and checks
`/healthz`. It never runs a studio in the foreground. The `rhobuilder-public.service` unit
runs the internal `deploy/public-hosting/run-control-plane.sh`; the old top-level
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
| `RHOBUILDER_PUBLIC_USER` | unit env file | non-secret display label shown in Studio settings |
| `RHOBUILDER_IDLE_MINUTES` | unit env file | idle stop hint shown in hosted copy |
| `RHOBUILDER_DSH_HOME`, `RHOBUILDER_WORKSPACE`, `RHOBUILDER_PORT` | unit env file | per-user paths and loopback port |
| `RHOBUILDER_PUBLIC_ALLOW_HTTP=1` | local testing only | allows an `http://` public URL in the launch check |

## Sign-in

- `/` without a control-plane session redirects to `/login`; API requests receive `401`
  with `code: "signed-out"` and `accountUrl: "<public origin>/login"`. An unauthenticated
  request that reaches a user instance directly renders the studio's branded **Sign in
  required** page with a link to `/login` instead of a raw DSH error.
- `/login` offers the configured providers (GitHub and/or Google). OAuth uses
  authorization-code + PKCE, a signed, short-lived state cookie (`Path=/oauth`) and a
  one-use server-side state record.
<!-- spec:IF-OAUTH-IDENTITY -->
- A verified email must match an admin-provisioned registry entry for that provider. The
  first login binds the provider subject to the email; a different subject cannot reuse the
  bound email. Unknown identities see "not invited"; there is no open registration.
- A successful login creates an in-memory session and a signed `rb_public_session` cookie
  (`HttpOnly`, `SameSite=Lax`, `Secure` when the public URL is HTTPS).
- The control plane exchanges the user's per-instance launch token server-side and keeps
  the DSH `dsh-auth-*` cookie in memory. The browser never sees the launch token or the DSH
  cookie. On an upstream `401`, the control plane re-reads the launch URL and retries once.
- The studio's sign-out route is intercepted in public mode and clears the control-plane
  session; `/logout` does the same for the login page. Signing out removes only that browser
  session. When the principal's last live session ends (by sign-out or expiry), the control
  plane stops their DSH instance, which clears its cached auth cookie and its in-memory
  wallet unlock. Other tabs or devices keep the instance running.

## Configuration and secrets

`/etc/rhobuilder/public.json` (see `deploy/public-hosting/public.json.example`) holds:

- `publicUrl` (one origin, no path prefix; HTTPS required for a public server),
- `listen` (loopback only, default `127.0.0.1:3090`),
- `stateDir` and `usersFile`,
- `sessionSecretFile` and per-provider `clientSecretFile` paths,
- `idleMinutes`, `maxActive`, `startTimeoutMs`, `portRange`, `allowedDomains`,
- `oauth.github` / `oauth.google` client ids and endpoints,
- `instance.helper` (default `["/usr/bin/sudo","-n","/usr/local/libexec/rhobuilder-instancectl"]`)
  and `instance.envFileDir`.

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

## Install and provision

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
   systemd units via `deploy/public-hosting/install.sh`, re-validates the config, and
   enables, restarts and health-checks `rhobuilder-public`. <!-- spec:IF-HEALTH-WAIT --> It is also the upgrade path.
4. Install the TLS proxy from `deploy/public-hosting/nginx.conf.example`. Only 443 is
   public; the control plane and all instances bind loopback.
5. Provision each user as root:
   ```sh
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json \
     user add alice --email alice@example.com --provider github --create-user
   ```
   This creates the Unix account when asked, allocates a loopback port, creates the private
   `DSH_HOME`, workspace and state directories, writes the 0600 non-secret env file
   `/etc/rhobuilder/public-users/<id>.env`, and adds the registry entry. `user list`,
   `user disable|enable` and `user remove` manage it. Removing a user keeps workspace data.

<!-- spec:IF-ADMIN-PROVISION -->
The instance env file holds only ports, paths, the public URL, trusted host and the display
label. It never contains a provider API key or OAuth secret.

## Lifecycle and limits

- An instance starts on the user's first request. Starting waits for the unit to publish
  its launch URL and accept loopback connections, exchanges the token for a DSH cookie,
  and fails closed (502) if the URL or cookie does not appear within `startTimeoutMs`.
- After `idleMinutes` with no HTTP or WebSocket activity, the instance is stopped. An open
  WebSocket keeps it warm. `maxActive` evicts the oldest idle instance; if every active
  instance has a live connection, a new user receives a 503 busy response.
- A WebSocket upgrade requires a valid control-plane session and a matching `Origin`; it
  is proxied to the same user's instance as HTTP.
- Each per-user unit runs as its Unix user with a private home, `ProtectSystem=strict`,
  `ProtectHome=read-only`, explicit write paths, `MemoryMax=1500M`, `TasksMax=256` and
  `CPUQuota=100%`.
- Restarting the control plane invalidates in-memory sessions and cached DSH cookies; it
  stops any units left by the previous process before opening the listener, and users sign
  in again. Restarting a unit rotates its launch token, which the control plane re-reads and
  re-exchanges on the next request. Launch URLs are fresh per start: the launcher removes the
  previous URL and writes its own atomically at 0600, and the control plane rejects a URL
  that did not change or whose host is neither the configured public authority nor a
  loopback address on the user's allocated port.

## Operations

- **Logs:** `journalctl -u rhobuilder-public` for sign-in and routing;
  `journalctl -u 'rhobuilder-public-instance@alice'` for one studio.
- **Backups:** back up `/var/lib/rhobuilder-public/users.json` and each user's home
  (`/home/<user>/.dsh`, `/home/<user>/rhobuilder-workspace`, including the encrypted
  wallet). Interactive provider keys are memory-only and are not in `.dsh` backups.
- **Upgrades:** update `/opt/rhobuilder`, rebuild the CLI, then run `sudo ./deploy-public.sh`
  to reinstall/restart and health-check the control plane; restart per-user units as needed.
  Re-run `npm --prefix deploy/public-hosting test` when DSH is upgraded;
  the launch-token/cookie adapter is isolated in `deploy/public-hosting/src/instances.mjs`
  and fails closed if the DSH flow changes.
- **Recovery:** if a unit fails, inspect its status and journal. The control plane returns
  a clear 502/503; a user's saved designs, wallet and key store remain in their home.
- **User removal:** `admin.mjs user remove <id>` deletes the registry entry and env file.
  Stop the unit separately and delete the home only if the data should be destroyed.

## Security boundary

- OAuth authenticates the person; each user still brings their own model-provider key and
  deploy wallet. OAuth client secrets and the control-plane session secret are server-only.
- Every user has a distinct Unix account, a private 0700 home, memory-only interactive
  provider keys and a separate unit; the control plane is unprivileged and does not persist
  or log provider keys or wallet passwords. Request bodies transit its memory while proxied.
- DSH credential records and per-user wallet files remain at rest under the per-user home;
  provider keys are not stored there for interactive sessions. Root or raw disk access can
  read remaining DSH records and the encrypted wallet ciphertext; the wallet password is not
  stored.
- The control plane validates `Host` and `Origin`; state-changing requests require a
  matching `Origin`. DSH independently enforces its own Host/Origin fence. Proxying strips
  the control-plane cookie and never forwards DSH `Set-Cookie` headers to the browser.
<!-- spec:IF-INSTANCECTL -->
- The root helper accepts only `start`, `stop`, `status` and `url` for validated user ids
  with an instance env file. User input never becomes a shell argument or unit name.

## Tests and CI

- The offline public-hosting suite has `66` tests.
- `make public-host-test` runs the unit tests, the process-level launcher/control-plane test,
  the artifact contract test, the instance-helper tests, Node syntax checks and shell syntax
  checks.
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
- `make public-host-smoke` starts two real hosted public DSH instances (no model key) and the
  real control plane with a mock OAuth IdP, checks separate homes and memory-only provider credentials, code
  exchange against real DSH, scrubbed server-wide keys and sign-out isolation. It returns
  `not_run` exit 2 when DSH is unavailable; CI runs `python3 tools/public_host_smoke.py
  --require`, so a missing DSH install fails.

CI has two dedicated blocking jobs in `.github/workflows/ci.yml`:

| Job | Runs | Proves |
|---|---|---|
| `public-hosting` | `RHOBUILDER_REQUIRE_ARTIFACT_TOOLS=1 make public-host-ci` after installing `shellcheck`, `nginx-light` and `systemd` | Offline unit/process/artifact contracts, access intent and doc claims; systemd/nginx/sudoers/shell syntax and launcher `--check` |
| `public-hosting-real` | pinned DSH install (npx, `~/.npm` cached by `harness.toml` version), `cargo build -p rhobuilder-cli`, `python3 tools/public_host_smoke.py --require --require-browser` | Real two-user hosted launch, real DSH entry/redirect/cookie routes, headless-browser sign-in page, DSH auth-cookie exchange through the control plane, environment/catalog fields, memory-only provider credentials, separate homes and scrubbed server keys |

Both jobs run on every push and pull request; `make check` also includes the offline
public-hosting tests through `access-test`. The `public-hosting` and `public-hosting-real`
check contexts are required status checks on `main` (added after this workflow landed) so a
change cannot merge while multi-user contracts are broken. The access intent binds the
process, artifact, helper and package contracts to named tests; see
[Access model](access-model.md).
