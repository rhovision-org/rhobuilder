# Public multi-user hosting

Public mode serves one OAuth-protected origin where several people can use the studio at
the same time with different provider keys. DSH 0.2.2-rc.5 is single-owner per process
(one credential store, one launch token, one workspace, one browser principal), so the
control plane starts one isolated DSH instance per account and reverse-proxies the existing
SPA to that instance.

This directory is the **public** environment. It is not the single-user hosting guide in
[`deploy/hosting`](../hosting/README.md), and it does not restore the removed REV gateway.

## What runs

- `rhobuilder-public.service`: the control plane (Node 24, no npm dependencies), bound to
  loopback. It serves `/login`, `/oauth/<provider>/*`, `/starting`, `/starting/retry`,
  `/rhobuilder/api/instance/status`, `/logout`, `/healthz`, `/admin` and
  `/rhobuilder/api/admin/*`, creates or finds an account
  from a verified Google/GitHub identity, stores accounts and sessions in a SQLite
  database, holds the DSH auth cookie server-side and proxies HTTP/WebSocket to the
  account's instance. After OAuth the browser lands on the authenticated `/starting`
  interstitial unless `startingInterstitial` (or its runtime override) is `false`, in
  which case it goes straight to the studio. The interstitial polls the instance-status
  endpoint (`starting`/`ready`/`error`) and moves to the studio when ready; failures and
  timeouts show a retry button instead of hanging on a held request.
- `/admin`: browser admin page for the server owner(s) named by `adminEmails` or
  `adminSubjects` in `public.json`. It lists accounts, moderates them
  (disable/enable/remove with session revocation, like `admin.mjs`) and toggles runtime
  launch settings such as `startingInterstitial`; admin identity is never stored on
  accounts or editable in-app. A same-origin JSON API backs the page under
  `/rhobuilder/api/admin/*`.
- `rhobuilder-public-instance@<account>.service`: one isolated DSH process per account,
  running `launch_dsh.py --hosted --environment public` as a systemd dynamic UID with a
  private `StateDirectory`, workspace, encrypted wallet, loopback port and systemd sandbox.
- `rhobuilder-instancectl` (root, fixed allowlist) starts/stops/checks an account's unit
  and reads its 0600 launch-token URL from the fixed private state path. The unprivileged
  control plane calls it through sudo.
- `admin.mjs`: moderation only — list, disable, enable or remove accounts, and root
  fallback for runtime launch settings (`setting get|set|reset startingInterstitial`).
  Accounts are created automatically by sign-in; there is no invite or provisioning
  command.
- `migrate.mjs`: idempotent upgrade import from the legacy invitation-era `users.json`
  into the account database and systemd state directories.

The control plane does not persist or log provider keys or wallet passwords; proxied
request bodies transit it in memory. Each user enters their own provider key in the Studio
dialog; it is held only in that user's studio process memory and is never written to
`.credentials.yaml` or browser storage. The hosted launcher strips every server-wide key
ref from the child environment. Users have separate state directories, workspaces and
encrypted deploy wallets; the wallet password stays only in that user's DSH process memory.

## Requirements

- A Linux VPS with systemd, Node 24, and nginx or Caddy with TLS for one hostname.
- GitHub and/or Google OAuth apps with callback URLs:
  - `https://<your-host>/oauth/github/callback`
  - `https://<your-host>/oauth/google/callback`
- The rhobuilder checkout at `/opt/rhobuilder` (or adjust paths in the units and sudoers).
- The `rhobuilder` CLI built in the checkout (`cargo build --release -p rhobuilder-cli`).

## Install

The checkout must be at `/opt/rhobuilder`. Prepare the config and secrets first, then
deploy with `deploy-public.sh`; it installs the units and helper, validates the config,
migrates any legacy accounts, restarts the control plane and checks `/healthz`.

1. Copy `public.json.example` to `/etc/rhobuilder/public.json` and set `publicUrl`, your
   host, OAuth client IDs, secret-file paths and optional owner settings
   (`startingInterstitial`, `adminEmails`, `adminSubjects`). Keep the config readable by
   root and the `rhobuilder-public` group (`0640` is enough when secrets live in separate
   files).
2. Write the secrets as `0600` files:
   ```sh
   sudo sh -c 'openssl rand -hex 32 > /etc/rhobuilder/public-session-secret'
   sudo sh -c 'printf %s "github-client-secret" > /etc/rhobuilder/github-client-secret'
   sudo chmod 0600 /etc/rhobuilder/public-session-secret /etc/rhobuilder/github-client-secret
   ```
3. Validate and deploy:
   ```sh
   ./deploy-public.sh --check
   sudo ./deploy-public.sh
   ```
4. Install the TLS proxy from `nginx.conf.example` (preserve `Host`, forward WebSocket and
   long timeouts). Only 443 is public; the control plane and every instance bind loopback.
5. Users sign in with GitHub or Google. First sign-in automatically creates an account,
   a private studio state directory, a loopback port and a session — no invitation or
   administrator approval. Operators can moderate (not create) accounts:
   ```sh
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json account list
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json account disable <id>
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json setting get startingInterstitial
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json setting set startingInterstitial false
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json setting reset startingInterstitial
   ```
   The same moderation and runtime launch-settings controls are available to configured
   owners at `/admin` (guarded by their verified OAuth account and Origin-checked POSTs);
   an admin cannot disable or remove their own account, and admin actions are logged to the
   control-plane journal.
   Disabling blocks sign-in and revokes sessions; removing deletes the account record and
   sessions but lets the same verified identity sign up again unless disabled.

## Operations

- **Start/stop:** instances start on the account's first request and stop after
  `idleMinutes` without HTTP/WebSocket activity. `maxActive` evicts the oldest idle
  instance; when every active instance has a live connection, new users get a clear 503
  busy response.
- **Logs:** `journalctl -u rhobuilder-public` for sign-in and routing;
  `journalctl -u 'rhobuilder-public-instance@<account>'` for one studio.
- **Backups:** back up `/var/lib/rhobuilder-public/accounts.sqlite3` and each account's
  systemd state directory (private `.dsh`, workspace, including the encrypted wallet).
  Never back up plaintext provider keys off the server unencrypted.
- **Upgrade:** update `/opt/rhobuilder`, rebuild the CLI, run `sudo ./deploy-public.sh`.
  Migration preserves legacy accounts and data and is safe to re-run.
- **Sign-out:** the studio's Sign out action clears the control-plane session. Sessions
  live in the account database and survive a control-plane restart; cached DSH cookies are
  re-exchanged on the next request after a restart.
- **Failed instance:** check the unit status and journal. If a user's launch URL or DSH
  auth flow changes in a DSH upgrade, the control plane fails closed with a 502 rather than
  guessing; update the adapter in `src/instances.mjs` and re-run `npm test`.

## Security boundaries

- OAuth signs the person in and creates an account; it does not provide a model key or
  wallet. The provider key and wallet remain independent, per-account capabilities.
- Each account is a distinct systemd dynamic UID with a private `0700` `StateDirectory`,
  memory-only interactive provider keys and systemd sandbox. The control plane never
  persists or logs provider keys or wallet passwords; proxied request bodies transit its
  memory. Users never share a studio process or workspace.
- Remaining DSH credential records and encrypted wallet files are per-account under the
  private state directory and protected by systemd/Unix ownership and modes. Root or raw
  disk access can read them; interactive provider keys are not stored there.
- OAuth client secrets, the session secret and server config are root/group read-only and
  never sent to the browser. The browser does not receive the DSH launch token or DSH auth
  cookie.
- Host and Origin are checked at the control plane and again by the per-account DSH
  instance. State-changing requests require a matching Origin.
- Root access is limited to `rhobuilder-instancectl` with four fixed lifecycle actions and
  validated account ids; it cannot create accounts or users, and user input never becomes a
  shell argument or unit name.

## Tests

```sh
npm --prefix deploy/public-hosting test
make public-host-test
```

The suite is offline: a mock OAuth provider and fake DSH upstreams cover PKCE/state,
automatic GitHub/Google signup, the post-login starting interstitial and instance-status
phases/retry, config-derived owner admin identity, admin moderation and runtime launch
settings (including the `startingInterstitial` toggle), subject binding,
disabled/conflicting identities, durable sessions, cookie signing, Host/Origin,
per-account isolation, logout, upstream 401 re-auth, WebSocket proxying, idle
stop/eviction, config/secret permissions, migration, account moderation and no-leak
checks. It runs in the `public-hosting` CI job.
