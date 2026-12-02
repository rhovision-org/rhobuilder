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

The gateway never holds a user signing key and never holds a provider API key.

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

The apex and tenant hosts are proxied by the gateway. The tenant DSH process
only listens on `127.0.0.1:<tenant-port>`; it passes its own host as
`--trusted-host` so DSH's Host/Origin fence accepts it.

Idle tenants are stopped after `IDLE_MINUTES`; their state survives. At most
`MAX_ACTIVE` tenants run at once. The oldest idle tenant is stopped to make room.
Open WebSockets count as activity.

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
  "writable": true
}
```

`url` is used for status and deploys, `exploreUrl` for balance and registry
reads, and `deployUrl` overrides the deploy endpoint. The testnet entry points
reads at node B because node A's explore budget is currently exhausted; replace
that with a local observer or HTTPS endpoint for production. `writable: false`
disables vault saves on that chain.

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
