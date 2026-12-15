# Hosting on a server

rhobuilder has three environments. They differ in who signs in, where keys live and how
many DSH processes run. Choose by who will use the server:

| Environment | Entry point | Sign-in | Keys and isolation | Suits |
|---|---|---|---|---|
| `local` | `./launch-local.sh` | launcher URL on loopback | one process, one `DSH_HOME`, one key | a workstation, demos |
| `private-hosted` | `tools/launch_dsh.py --hosted` (or the systemd template in `deploy/hosting`) | launch-token URL (optionally behind basic auth/OIDC) | one Unix user, one process, one `DSH_HOME` per person | one remote user or a small trusted group |
| `public` | `sudo ./deploy-public.sh` (from `/opt/rhobuilder`) | OAuth (GitHub/Google) at one control-plane origin | one isolated DSH instance per user, private `DSH_HOME` and workspace, no server-wide key | a public or shared server with multiple simultaneous users |

<!-- spec:IF-LAUNCH-ENTRY -->
`./launch-local.sh` is the local studio command for a source checkout or package; it
refuses server-only options. `./deploy-public.sh` is the public-server deployment command;
it never launches a studio in the foreground. The launcher exports
`RHOBUILDER_ENVIRONMENT` (`local`, `private-hosted` or `public`), and
the studio API reports it with the sign-in mode (`launch-link` or `oauth`). Public mode is
the only environment that accepts many simultaneous users with different provider keys;
see [Public multi-user hosting](public-hosting.md). DSH has one owner identity and one
credential store per process, so all environments still isolate users by process; there is
never a shared multi-tenant DSH process.

## Private single-user hosting

The rest of this page describes `private-hosted` mode: **one user, one process, one key**.
Each person gets a Unix account, a dedicated rhobuilder/DSH process, a dedicated `DSH_HOME`
and a dedicated workspace. Their provider key is stored only in their own
`~/.dsh/.credentials.yaml` (mode 0600), exactly as it is on a laptop.

## Topology

```text
browser --https--> nginx/Caddy (TLS, Host preserved)
                        |
                        v
             per-user rhobuilder/DSH process
             User=alice, DSH_HOME=/home/alice/.dsh
             workspace=/home/alice/rhobuilder-workspace
             bind 127.0.0.1:<per-user port>
                        |
                        +-- key entered at first run -> ~/.dsh/.credentials.yaml (0600)
```

Each DSH instance binds loopback only. The reverse proxy is the public listener. DSH's
launch-token URL and signed cookie still protect the instance; the proxy may add basic
auth or OIDC as an extra fence.

## Launch a hosted instance

```sh
python3 tools/launch_dsh.py web \
  --hosted \
  --dsh-home /home/alice/.dsh \
  --workspace /home/alice/rhobuilder-workspace \
  --host 127.0.0.1 --port 3081 --no-open \
  --public-url https://alice.studio.example/ \
  --trusted-host alice.studio.example
```

`--hosted` has three effects:

1. It requires explicit `--dsh-home` and `--workspace`, so an instance cannot silently
   join another user's home or checkout.
2. It removes every declared provider key ref (for example `DEEPSEEK_API_KEY`,
   `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`) from the child environment. A key exported
   globally in the service environment cannot serve every user. The warning names the
   refs it removed; values are never printed.
3. It turns off cross-home key hints: an instance never inspects or advertises another
   user's key store.

The launcher forwards `--host`, `--public-url`, `--trusted-host`, `--tls-cert` and
`--tls-key` to DSH. Wildcard binds (`0.0.0.0`, `::`) are refused; keep DSH on loopback and
let the proxy listen publicly. Hosted patches and exported skills stay under the user's own
DSH home, and the process runs from the user's own workspace, so two users never race on
the shared checkout's `.dsh/` tree or read its `.env`. Keep the shared checkout free of
`.env` files with provider keys anyway; the launcher warns if it finds one.

## First run and the key

The instance starts without a key. The setup dialog asks for a provider and key; by default
DSH writes it to that user's `~/.dsh/.credentials.yaml` with mode 0600. The key is never
logged, returned by a host route, placed in a URL or stored in the browser unless browser
mode is enabled below. Other users cannot read it, and their instances never use it.

The Studio panel marks hosted instances and names the per-instance credential-store path.
A backup of a user's `~/.dsh` includes the 0600 key file; either back it up with per-user
encryption or omit `.credentials.yaml` and have the user re-enter the key after restore.

## Public multi-user hosting

For a public server where several people use the studio at the same time with different
keys, deploy the control plane with `sudo ./deploy-public.sh` instead of exposing
individual per-user units. Do not use `./launch-local.sh` on a server.
A small OAuth control plane at one origin signs users in, starts/stops one isolated
`rhobuilder-public-instance@<user>.service` per authenticated user, and reverse-proxies the
same SPA to that instance. Each user still has a private `DSH_HOME`, workspace and key
store, and no server-wide provider key is used. See
[Public multi-user hosting](public-hosting.md) for OAuth setup, provisioning, systemd, TLS
and operations.

## Browser-stored provider keys

To mark the provider credential as browser based and keep it out of the server-side
credential file, set a top-level marker in `~/.dsh/.credentials.yaml`:

```yaml
version: 1
browser: true
```

`storage: browser`, `storage: browser based`, `mode: browser` and `browser: based` are
accepted as aliases; spaces, hyphens and underscores are ignored when comparing the value.
DSH keeps unknown top-level keys when it rewrites its own credential records. Restart the
process after changing the marker; the launcher reads it at launch and reports
`browserCredentials: true` in `--check --json` and the studio catalog.

In browser mode the browser stores each provider key in `localStorage` under
`rhobuilder.credentials` and sends it to the running host to satisfy DSH's credential seam
in memory. The key is not written to `.credentials.yaml`, `storedKeyRefs` is empty and the
catalog names `browser storage (localStorage)` as the store. Model calls resolve the key
from the host's in-memory map; a restart clears that map until the browser rehydrates the
key on the next page load. The DSH browser-session record in `.credentials.yaml` is
unaffected.

Limitations: `localStorage` is readable by scripts on the same origin, so use a trusted
origin and keep XSS defenses current. Clearing browser storage removes the key and it must
be entered again. The host holds the key in memory while the page is active. DSH has one
owner identity and one credential seam per process, so that in-memory map is shared by
every browser connected to the same instance: while one browser has hydrated a key, another
visitor to that public instance can use it. Browser mode keeps keys out of the server's
persistent store but does not isolate concurrent visitors; put a gate in front of a public
host or run one process and `DSH_HOME` per user.

## Reverse proxy

The proxy must:

- terminate TLS;
- preserve the browser-visible `Host` header;
- pass that same authority as `--trusted-host`;
- forward WebSocket upgrades and keep long read timeouts.

DSH's admission fence reads `Host` and `Origin` and ignores `X-Forwarded-*`. A rewritten
`Host` fails admission; a mismatched `Origin` is refused.

A complete nginx block and the Caddy equivalent are in
`deploy/hosting/nginx.conf.example`. The systemd template
`deploy/hosting/rhobuilder-studio@.service` runs one unit per Unix account, and
`deploy/hosting/run.sh` writes the launch URL to `~/.rhobuilder/url` (0600) instead of the
shared journal. See `deploy/hosting/README.md` for provisioning steps.

## Lifecycle

- **Login.** Open the launch-token URL from `~/.rhobuilder/url`. DSH exchanges it for a
  signed, HttpOnly cookie and redirects to the clean URL. Send the URL privately: it is a
  bearer credential for that process.
- **Sign out.** **Settings → Rhobuilder settings → Studio session → Sign out of this
  browser** clears this browser's DSH cookie in place and shows a **Signed out** dialog with
  **Sign in again**. Hosted users go back to the account page; local users paste the launch
  link the launcher printed. It does not stop the unit or revoke the launch token. A browser
  that already holds a valid cookie stays signed in across a restart until the cookie
  expires (DSH default 30 days) or that browser signs out. Restart the unit to rotate the
  sign-in link.
- **Restart.** Sessions and the stored key survive in `~/.dsh`; the old token URL does not.
- **Upgrade.** Upgrade the shared checkout, then restart every per-user unit.
- **Isolation.** Do not run two people's instances under one Unix account or one
  `DSH_HOME`.

## What this deployment does not do

It does not hold a plaintext signing key or share one provider key between users. The
per-user deploy wallet is encrypted inside that user's workspace; the CLI decrypts it and
owns signing, and a deploy needs a plan plus a separate confirmation. It does not expose a
wildcard bind, a public `/docs` file server or a multi-tenant process. See
[Wallet and deploys](wallet.md), [Security model](security.md) and
[Studio contract](studio-spec.md).
