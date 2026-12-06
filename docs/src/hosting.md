# Hosting on a server

rhobuilder can run on a shared server for a small team. The supported shape is **one user,
one process, one key**: each person gets a Unix account, a dedicated rhobuilder/DSH process,
a dedicated `DSH_HOME` and a dedicated workspace. Their provider key is stored only in
their own `~/.dsh/.credentials.yaml` (mode 0600), exactly as it is on a laptop.

There is no shared credential store, no server-wide provider key and no multi-tenant DSH
process. DSH has one owner identity and one credential store per process, so anything
smaller than one process per user would share a key.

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

The instance starts without a key. The setup dialog asks for a provider and key; DSH writes
it to that user's `~/.dsh/.credentials.yaml` with mode 0600. The key is never logged,
returned by a host route, placed in a URL or stored in the browser. Other users cannot read
it, and their instances never use it.

The Studio panel marks hosted instances and names the per-instance credential-store path.
A backup of a user's `~/.dsh` includes the 0600 key file; either back it up with per-user
encryption or omit `.credentials.yaml` and have the user re-enter the key after restore.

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
  sign-in link, and sign out of the REV portal separately if you used it.
- **Idle stop.** The REV gateway stops a tenant after `IDLE_MINUTES` (default 30) without a
  live studio connection. Chats and designs survive; the studio shows a **Studio asleep**
  dialog and signs you in again to restart it. A local launch has no idle timeout.
- **Restart.** Sessions and the stored key survive in `~/.dsh`; the old token URL does not.
- **Upgrade.** Upgrade the shared checkout, then restart every per-user unit.
- **Isolation.** Do not run two people's instances under one Unix account or one
  `DSH_HOME`.

## REV-gated tenancy

`deploy/rev-gateway` is an optional front door for a public REV community. A browser
secp256k1 challenge proves control of an address; the gateway checks the live
`revVault.getBalance` on the selected rholo network and starts the matching
`rhobuilder-tenant@<id>` DynamicUser unit. Each tenant still has one DSH process, one
`DSH_HOME` and one workspace. The vault page saves workspace files to the user's own
signed registry slot: the browser signs the deploy and the user pays phlo. Provider keys
and live DSH sessions stay in the tenant's local credential store and are never written
on chain. The same REV key becomes the tenant deploy wallet: the browser uploads only an
encrypted V3 keystore, and the tenant imports it with the wallet password. The tenant env
carries the public address, network and explore URL so wallet balance reads use the same
node as the login gate. See `deploy/rev-gateway/README.md` for topology, wildcard
DNS/certificate, network failover, limits and operations.

## What this deployment does not do

It does not hold a plaintext signing key or share one provider key between users. The
per-user deploy wallet is encrypted inside that user's workspace; the CLI decrypts it and
owns signing, and a deploy needs a plan plus a separate confirmation. It does not expose a
wildcard bind, a public `/docs` file server or a multi-tenant process. See
[Wallet and deploys](wallet.md), [Security model](security.md) and
[Studio contract](studio-spec.md).
