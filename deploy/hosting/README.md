# Hosting rhobuilder on the rho-vision server

This is a **one user, one process, one key** deployment. Each person gets a Unix account,
a dedicated rhobuilder/DSH process, a dedicated `DSH_HOME` and a dedicated workspace.
The key each person enters at first run is stored only in their own
`~/.dsh/.credentials.yaml` (mode 0600). There is no shared credential store and no
server-wide provider key.

## Prerequisites on the server

- A release package or source checkout at `/opt/rhobuilder`, owned by root and read-only
  to users. The unit calls `tools/launch-rhobuilder.sh`, which expects the packaged
  `bin/rhobuilder`; for a source checkout, build it and place it there or adjust the
  wrapper's `--rhobuilder` path.
- One Unix account per person, e.g. `alice`.
- Node 24.9+ and Python 3 on `PATH` for every account.
- nginx or Caddy with a wildcard certificate for the studio domain.

## Provision a user

```sh
useradd --create-home --shell /bin/bash alice
install -d -o alice -g alice -m 0700 /home/alice/.dsh /home/alice/rhobuilder-workspace
install -d -o alice -g alice -m 0700 /home/alice/.rhobuilder

cat >/etc/rhobuilder/alice.env <<'EOF'
RHOBUILDER_PORT=3081
RHOBUILDER_PUBLIC_URL=https://alice.studio.rho-vision.example/
RHOBUILDER_TRUSTED_HOST=alice.studio.rho-vision.example
EOF
chmod 0644 /etc/rhobuilder/alice.env
```

`/etc/rhobuilder/<user>.env` must contain only the port, public URL and trusted host.
Never put a provider API key there. Hosted mode also strips every declared provider key
from the service environment, so a key exported globally cannot serve every user.

Install the unit and the proxy block:

```sh
cp deploy/hosting/rhobuilder-studio@.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now rhobuilder-studio@alice

cp deploy/hosting/nginx.conf.example /etc/nginx/conf.d/alice.conf
# edit the server_name, certificate and upstream port for the user
nginx -t && systemctl reload nginx
```

## Give the user their login URL

DSH prints one launch-token URL per process. `deploy/hosting/run.sh` captures it and
writes it to `~/.rhobuilder/url` (0600) instead of the shared journal:

```sh
sudo -u alice cat /home/alice/.rhobuilder/url
```

Send it over a private channel. Opening the URL exchanges the token for a signed,
HttpOnly cookie and redirects to the clean URL. The token is a bearer credential for that
process; do not paste it into a ticket, chat room or shared document.

By default, on first run the setup dialog asks for a provider and key. The key is written
by DSH to `/home/alice/.dsh/.credentials.yaml` with mode 0600. Nobody else can read it; no
other user's instance uses it.

To mark provider credentials as browser based instead, add `browser: true` (or
`storage: browser based`) at the top level of `~/.dsh/.credentials.yaml` and restart the
unit. The launcher enables browser mode; the browser stores keys in `localStorage` and the
host holds them in memory only, never in `.credentials.yaml`. See
[Hosting on a server](../../docs/src/hosting.md#browser-stored-provider-keys).

## Lifecycle

- **Restart** the unit to rotate the launch token. Sessions survive in
  `~/.dsh/sessions`, and the stored key survives in the credential store.
- **Sign out** from **Settings → Rhobuilder settings → Studio session → Sign out of this
  browser**. That clears this browser's DSH cookie only, then shows a **Signed out** dialog;
  hosted users return through the account page, local users paste the launcher link. It does
  not stop the unit. A browser that already holds a valid cookie stays signed in until the
  cookie expires (DSH default 30 days) or that browser signs out, even across a restart.
- **Stop** the unit when the user is away. The token URL stays valid until the process
  restarts.
- **Upgrade** the shared checkout, then `systemctl restart 'rhobuilder-studio@*'`.
- **Back up** a user's home only if you intend to back up their credential store. A backup
  of `~/.dsh` includes the 0600 key file. Prefer per-user encrypted backups, or omit
  `.credentials.yaml` and let the user re-enter the key after restore.

## Rules

1. Never run two people's instances under one Unix account. The process, `DSH_HOME` and
   key store are the isolation boundary.
2. Never share one `DSH_HOME` between people.
3. Never bind DSH to `0.0.0.0`/`::`. DSH rejects wildcards; keep `--host 127.0.0.1` and let
   the proxy listen publicly.
4. Preserve the browser-visible `Host` header in the proxy and pass the same authority as
   `--trusted-host`. DSH ignores `X-Forwarded-*` for admission.
5. Keep keys out of `/etc/rhobuilder/*.env`, unit files, URLs, logs and design files.
