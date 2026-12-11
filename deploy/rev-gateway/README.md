# REV gateway

`deploy/rev-gateway` turns the single-owner DSH studio into a REV-gated,
per-REV tenant service:

```text
browser wallet (secp256k1 stays in the tab)
        |
        | challenge signature, then a user-signed registry deploy
        v
build.rholo.org  ──  rev-gateway  ──  rholo node
        |                 |               balance, explore, deploy
        |                 +── rhobuilder-tenant@<id>  (DynamicUser)
        |                         DSH_HOME / workspace / provider key store
        v
<id>.build.rholo.org
```

The gateway never holds a user signing key or wallet password and never holds a
provider API key. It stores only the browser-encrypted V3 handoff until the
tenant imports it.

## Login and tenancy

1. The browser generates or imports a secp256k1 key and keeps it in
   `sessionStorage`. It never posts the secret.
2. The gateway issues a one-use challenge. The browser signs it.
3. The gateway derives the REV address from the public key, then reads
   `revVault.getBalance` on the selected rholo instance.
4. If the address has REV, the gateway derives a tenant id from
   `sha256(network:address)`, starts `rhobuilder-tenant@<id>`, and waits for
   that tenant's DSH launch-token URL.
5. The browser gets `https://<id>.build.rholo.org/?token=...`. The tenant unit
   is a systemd `DynamicUser` with its own `StateDirectory`, `DSH_HOME`,
   workspace, credential store and loopback port. There is one DSH process per
   tenant; DSH is never shared between REV identities.

### Test-network faucet

On a writable network with a `faucet` entry, the login page shows **Get test REV**.
The browser posts only the derived REV address to `POST /api/faucet`; the gateway
calls the network's faucet and records a short-lived grant tied to that address. The
page polls `GET /api/balance` while the deploy settles, then signs the normal login
challenge and continues automatically. This avoids the usual copy-address →
leave-the-site → faucet → wait → return loop.

The faucet grant allows login while the REV balance is still waiting for
finality on a test network. It is not a real-value faucet and it never bypasses
the signature check: only the key that controls the address can use the grant.
Grants expire (`FAUCET_GRANT_TTL_MS`, default 30 minutes). Requests are limited
per address (`FAUCET_COOLDOWN_MS`, default 10 minutes) and per connection
(`FAUCET_IP_LIMIT`/`FAUCET_IP_WINDOW_MS`, default 10 per hour), and concurrent
requests for the same address are refused. The faucet is enabled only for
networks whose config has a `faucet` URL and `writable: true`; history has none.

### Read-only browser wallets

The access page can connect MetaMask or Brave Wallet without creating a local key. It
calls `eth_requestAccounts` only and derives the REV address from the Ethereum account
(`00000000 || keccak256(eth)` plus a BLAKE2b checksum). The address gets a balance via
`GET /api/balance?network=<id>&address=<REV>` and can request the faucet. This connection
is read-only: the gateway login challenge needs a raw secp256k1 signature and a rholo
deploy needs the D-1 DER-over-BLAKE2b signature, neither of which EIP-1193 can produce. To
sign in, generate a test key or import a funded key.

### Generated test wallet

The sign-in page walks through four numbered steps; each unlocks when the previous one is
done. **1. Generate test key** creates a fresh key in the tab. **2.** The user enters the
studio wallet password. **3. Get test REV** downloads a V3 keystore under that password
**before** funding, requests the faucet and, once the balance appears, signs the login
challenge automatically. **4. Open studio** opens the tenant. A key that already holds REV
can be imported under *Already hold REV? Use your own key*; it skips the faucet and signs
in with **Sign in** (also shown as **Retry sign-in** if the automatic sign-in fails). The
rholo instance selector sits in the page header. The
page polls `GET /api/balance` and reports `requesting → accepted → waiting → funded`, with
Cancel and Retry on timeout or rate limit. `POST /api/faucet` accepts `wait: false`: it
returns `status: "accepted"` with the deploy id immediately and keeps a background waiter
for the login grant. With `wait: true` (the default), a still-pending deploy returns `202`
with `status: "pending"` instead of a 502.

### One key for login and deploys

The same REV key also becomes the tenant's rhobuilder deploy wallet. The login
form asks for a **studio wallet password**. After the challenge is accepted, the
browser encrypts the key as a Web3 v3 keystore (scrypt, AES-128-CTR, keccak MAC)
and POSTs only the ciphertext and public address to `POST /api/wallet`. The
gateway writes it to the tenant workspace as `.ops/wallet/incoming.json` (0644
inside the tenant's 0700 state root) and never sees the key or the password.

The tenant startup dialog detects the incoming keystore and asks once for the
same wallet password. `rhobuilder wallet import` then writes the normal
encrypted `.ops/wallet/wallet.json` (0600), generates the remaining ops roles,
and deletes the handoff. On later logins the same ciphertext is re-uploaded; a
matching wallet is unlocked with the password instead of replaced.

The tenant env file now also carries public values:
`RHOBUILDER_TENANT_ADDRESS`, `RHOBUILDER_TENANT_NETWORK`,
`RHOBUILDER_EXPLORE_URL`, `RHOBUILDER_ACCOUNT_URL` and
`RHOBUILDER_IDLE_MINUTES`. The wallet balance uses that explore URL when the
tenant network matches, so it reads the same node as the login gate instead of
the exhausted testnet default. The studio uses the account URL and idle window
in its signed-out/asleep copy; neither value is a secret.

The apex and tenant hosts are proxied by the gateway. The tenant DSH process
only listens on `127.0.0.1:<tenant-port>`; it passes its own host as
`--trusted-host` so DSH's Host/Origin fence accepts it.

Idle tenants are stopped after `IDLE_MINUTES`; their state survives. At most
`MAX_ACTIVE` tenants run at once. The oldest idle tenant is stopped to make room.
Open WebSockets count as activity. An open studio tab that sleeps loses its
socket, so the tenant can be stopped; the studio then shows "went to sleep" with
a link back to the account page instead of a raw transport error.

## User-signed rholo persistence

The **Vault** page at `/vault` saves one selected workspace file, or all of
them in one snapshot, into the user's own `rho:id` signed registry slot:

- the gateway reads the current slot, merges the file, and prepares a
  `rho:registry:insertSigned:secp256k1` deploy;
- the browser signs the exact `DeployDataProto` with the same key;
- the gateway verifies the signature and relays it to the node;
- the user pays phlo from their REV balance.

The slot value is a canonical, base64-encoded JSON document:

```json
{
  "format": "rhobuilder.vault/v1",
  "network": "testnet",
  "address": "1111…",
  "updatedAt": 1796212000000,
  "files": {
    "designs/example.json": {
      "sha256": "sha256:…",
      "content": "{…}",
      "updatedAt": 1796212000000
    }
  }
}
```

Rules and limits:

- **On-chain data is public.** Never save provider keys, passwords or other
  secrets. Provider keys belong in the tenant's local `DSH_HOME`.
- A registry slot holds one value. If the key's slot already contains a
  non-rhobuilder value, the gateway refuses rather than overwriting it. Use a
  dedicated REV key for the vault if the key already anchors other data.
- Files are capped at `VAULT_FILE_MAX` bytes; the whole vault at
  `VAULT_TOTAL_MAX`; `PHLO_LIMIT` controls the deploy's phlo ceiling.
- Reads are from finalized state. A freshly funded address or a just-submitted
  save may not be visible to finalized reads until finality advances; the save
  response includes the inclusion block and its block hash.

## Networks

`networks.example.json` includes testnet, playground and the read-only history
chain. Copy it to `/etc/rhobuilder/networks.json`. Each entry may set:

```json
{
  "label": "rholo testnet",
  "url": "https://testnet.rhobot.net",
  "exploreUrl": "http://167.99.43.214:40403",
  "deployUrl": null,
  "shard": "/testnet",
  "writable": true,
  "faucet": {
    "url": "https://testnet.rhobot.net/api/v1/faucet",
    "amount": 30000000
  }
}
```

`url` is used for status and deploys, `exploreUrl` for balance and registry
reads, and `deployUrl` overrides the deploy endpoint. The testnet entry points
reads at node B because node A's explore budget is currently exhausted; replace
that with a local observer or HTTPS endpoint for production. `writable: false`
disables vault saves on that chain. A `faucet` entry enables the **Get test REV**
button for that network; omit it or use `writable: false` to leave the faucet
off. The faucet URL is trusted configuration; do not expose an arbitrary
user-supplied URL.

The gateway writes the selected network’s `exploreUrl` into the tenant env, so the
studio wallet balance uses the same read node as login. Studio **deploys** still use the
committed `registry/networks/<network>.json` profile; keep the testnet gateway entry and
that profile on the same chain, and add a registry profile before offering a gateway
network for studio deploys. Playground/history remain vault/tenancy networks until their
profiles exist.

## Install

Prerequisites: Node 24, Python 3, systemd, nginx, a wildcard DNS record and a
wildcard TLS certificate for the tenant domain, and a shared DSH install:

```sh
mkdir -p /opt/rhobuilder-dsh
cd /opt/rhobuilder-dsh
npm init -y
npm install @deepseek-ai/dsh@0.2.2-rc.5
```

Then install the gateway:

```sh
cd /srv/rhobuilder/deploy/rev-gateway
npm ci
npm run build:wallet
```

`public/wallet.js` is generated and gitignored. Always run `npm run build:wallet`
after changing `src/wallet-core.mjs`; a stale bundle leaves `RBWallet`
undefined and the access page unusable. `make gateway-test` (CI) rebuilds it
and checks the expected exports.

Create `/etc/rhobuilder/broker.env` (mode 0600):

```sh
SESSION_SECRET=<64 hex characters>
NETWORKS_FILE=/etc/rhobuilder/networks.json
PORT=3090
HOST=127.0.0.1
PUBLIC_HOST=build.rholo.org
TENANT_DOMAIN=build.rholo.org
STATE_DIR=/var/lib/rhobuilder-broker
TENANT_ENV_DIR=/etc/rhobuilder/tenants
TENANT_STATE_ROOT=/var/lib/private/rhobuilder-tenants
MAX_ACTIVE=3
IDLE_MINUTES=30
MIN_BALANCE_DROPS=1
PHLO_LIMIT=2000000
# Optional faucet limits (defaults shown). Faucets are configured per network.
FAUCET_COOLDOWN_MS=600000
FAUCET_IP_LIMIT=10
FAUCET_IP_WINDOW_MS=3600000
FAUCET_GRANT_TTL_MS=1800000
FAUCET_MAX_WAITERS=16
# The user-facing balance read is rate-limited, cached and bounded so it cannot
# drain the node's explore budget.
BALANCE_IP_LIMIT=60
BALANCE_IP_WINDOW_MS=60000
BALANCE_CACHE_MS=3000
BALANCE_MAX_INFLIGHT=8
EXPLORE_TIMEOUT_MS=8000
# Trust X-Real-IP/X-Forwarded-For only from the loopback nginx proxy. Use "any"
# only behind a trusted network boundary; an untrusted peer is never forwarded.
TRUSTED_PROXY=loopback
```

Install `rhobuilder-broker.service` and `rhobuilder-tenant@.service` from this
directory, then:

```sh
systemctl daemon-reload
systemctl enable --now rhobuilder-broker
```

The tenant template expects the shared DSH binary at
`/opt/rhobuilder-dsh/node_modules/.bin/dsh` and the checkout at
`/srv/rhobuilder`. Adjust those paths in the unit if needed.

The tenant host resolves `rhobuilder` from `target/release/rhobuilder` (then debug, then
`PATH`). Rebuild/redeploy that binary whenever the CLI changes; the unit runs with a
read-only `/srv`, so the `cargo run` fallback cannot build there. The wallet commands must
be present for the sign-in key handoff.

Use `nginx.conf.example` for the apex and wildcard vhost. The broker must be
behind TLS; do not expose port 3090.

## Operations

```sh
systemctl status rhobuilder-broker
journalctl -u rhobuilder-broker -f
systemctl list-units 'rhobuilder-tenant@*'
systemctl stop rhobuilder-tenant@<id>
```

The gateway writes tenant records to
`/var/lib/rhobuilder-broker/tenants.json` (mode 0600) and tenant env files to
`/etc/rhobuilder/tenants/<id>.env`. The tenant's launch-token URL is written by
the existing `deploy/hosting/run.sh` to its state directory and is a bearer
credential; do not put it in tickets or logs.

## Security boundaries

- The gateway runs as root because it starts systemd tenant units. Keep its
  code and `/etc/rhobuilder` root-owned. It is not a place for third-party
  plugins.
- Tenant processes are `DynamicUser` instances. The OS root and gateway root can
  still read tenant state; that is the operator trust boundary.
- The browser key is in `sessionStorage` and is exposed to any XSS on the
  gateway origin. The pages are self-hosted, have a strict CSP and load no
  third-party scripts. Use a dedicated REV key, not a high-value wallet key.
- Losing the key loses the ability to sign in, restore the tenant, and update
  the registry slot. There is no recovery service.
- The vault is public chain data. Provider keys and DSH session secrets are not
  written on chain.

## Tests

```sh
npm test
```

The tests cover key/address/registry derivation, challenge signatures, deploy
signatures and vault term construction.
