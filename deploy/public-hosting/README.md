# Public multi-user hosting

Public mode serves one OAuth-protected origin where several people can use the studio at
the same time with different provider keys. DSH 0.2.2-rc.5 is single-owner per process
(one credential store, one launch token, one workspace, one browser principal), so the
control plane starts one isolated DSH instance per authenticated user and reverse-proxies
the existing SPA to that instance.

This directory is the **public** environment. It is not the single-user hosting guide in
[`deploy/hosting`](../hosting/README.md), and it does not restore the removed REV gateway.

## What runs

- `rhobuilder-public.service`: the control plane (Node 24, no npm dependencies), bound to
  loopback. It serves `/login`, `/oauth/<provider>/*`, `/logout` and `/healthz`, checks the
  OAuth identity against the provisioned registry, holds the DSH auth cookie server-side
  and proxies HTTP/WebSocket to the user's instance.
- `rhobuilder-public-instance@<user>.service`: one isolated DSH process per user, running
  `launch_dsh.py --hosted --environment public` as that Unix user with a private
  `DSH_HOME`, workspace, encrypted wallet, loopback port and systemd sandbox.
- `rhobuilder-instancectl` (root, fixed allowlist) starts/stops/checks a user's unit and
  reads its 0600 launch-token URL. The unprivileged control plane calls it through sudo.
- `admin.mjs`: root-run provisioning of the registry, Unix account, directories and
  instance env file.

The control plane does not persist or log provider keys or wallet passwords; proxied
request bodies transit it in memory. Each user enters their own provider key in the Studio
dialog; it is held only in that user's studio process memory and is never written to
`.credentials.yaml` or browser storage. The hosted launcher strips every server-wide key
ref from the child environment. Users have separate workspaces and encrypted deploy
wallets; the wallet password stays only in that user's DSH process memory.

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
restarts the control plane and checks `/healthz`.

1. Copy `public.json.example` to `/etc/rhobuilder/public.json` and set `publicUrl`, your
   host, OAuth client IDs and secret-file paths. Keep the config readable by root and the
   `rhobuilder-public` group (`0640` is enough when secrets live in separate files).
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
5. Provision each invited user (the Unix account and home are created once):
   ```sh
   node deploy/public-hosting/admin.mjs --config /etc/rhobuilder/public.json \
     user add alice --email alice@example.com --provider github --create-user
   ```
   The first OAuth login binds the provider subject to that email. Unknown emails are
   refused; there is no open registration. `user list|disable|enable|remove` manage the
   registry. Removing a user keeps their workspace data unless you delete it yourself.

## Operations

- **Start/stop:** instances start on the user's first request and stop after `idleMinutes`
  without HTTP/WebSocket activity. `maxActive` evicts the oldest idle instance; when every
  active instance has a live connection, new users get a clear 503 busy response.
- **Logs:** `journalctl -u rhobuilder-public` for sign-in and routing;
  `journalctl -u 'rhobuilder-public-instance@alice'` for one studio.
- **Backups:** back up `/var/lib/rhobuilder-public/users.json` and each user's home
  (`/home/<user>/.dsh`, `/home/<user>/rhobuilder-workspace`, including the encrypted
  wallet). Never back up plaintext provider keys off the server unencrypted.
- **Upgrade:** update `/opt/rhobuilder`, rebuild the CLI, run `sudo ./deploy-public.sh`,
  and stop idle instances (or restart each `rhobuilder-public-instance@<user>`).
- **Sign-out:** the studio's Sign out action clears the control-plane session. Restarting
  the control plane invalidates in-memory sessions and cached DSH cookies; users sign in
  again.
- **Failed instance:** check the unit status and journal. If a user's launch URL or DSH
  auth flow changes in a DSH upgrade, the control plane fails closed with a 502 rather than
  guessing; update the adapter in `src/instances.mjs` and re-run `npm test`.

## Security boundaries

- OAuth signs the person in; it does not provide a model key. The provider key and wallet
  remain independent, per-user capabilities.
- Each user is a distinct Unix account with a private `0700` home, memory-only interactive
  provider keys and systemd sandbox. The control plane never persists or logs provider
  keys or wallet passwords; proxied request bodies transit its memory.
- Remaining DSH credential records and encrypted wallet files are per-user under the home
  and protected by Unix ownership/modes. Root or raw disk access can read them; interactive
  provider keys are not stored there.
- OAuth client secrets, the session secret and server config are root/group read-only and
  never sent to the browser. The browser does not receive the DSH launch token or DSH auth
  cookie.
- Host and Origin are checked at the control plane and again by the per-user DSH instance.
  State-changing requests require a matching Origin.
- Root access is limited to `rhobuilder-instancectl` with a fixed action allowlist and
  validated user ids; user input never becomes a shell argument or unit name.

## Tests

```sh
npm --prefix deploy/public-hosting test
make public-host-test
```

The suite is offline: a mock OAuth provider and fake DSH upstreams cover PKCE/state,
allowlist and subject binding, cookie signing, Host/Origin, two-user isolation, logout,
upstream 401 re-auth, WebSocket proxying, idle stop/eviction, config/secret permissions,
registry provisioning and no-leak checks.
