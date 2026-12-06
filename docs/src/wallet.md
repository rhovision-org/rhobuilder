# Wallet and deploys

rhobuilder needs two local keys:

1. a **model-provider API key** for the studio's agent, and
2. a **REV deploy wallet** for testnet (and eventually mainnet) deploys.

The startup dialog asks for both. The API key follows the DSH credential-store path
([Studio tour](ui.md)); the wallet is encrypted and stays on the machine.

## Create or import the wallet

Open the startup dialog or **Studio → Deploy wallet**:

- **Create**: choose a password of at least 8 characters. The wallet is generated locally
  and stored at `<workspace>/.ops/wallet/wallet.json` with mode 0600.
- **Import**: load an RWallet/MetaMask Web3 v3 keystore plus its password, or paste a
  32-byte private key and choose a new password. The keystore password protects the local
  wallet after import; for a raw key choose at least 8 characters. The imported key becomes
  the deployer; the remaining ops roles a deploy needs are generated locally.

The private key is never written in plaintext. The wallet file is a scrypt/AES-128-CTR
encrypted bundle with a keccak MAC. The address stored beside the ciphertext is only
displayed after an unlock verifies the password; treat a locked wallet's sidecar as a hint.

### REV-gated gateway deployments

When the studio is opened through `deploy/rev-gateway`, the REV key used to sign in is
also the deploy key. The gateway login form asks for a **studio wallet password**; the
browser encrypts the sign-in key as a V3 keystore and the gateway writes only that
ciphertext into the tenant workspace. The startup dialog then shows **Use the REV key you
signed in with**: enter the same password once, and `rhobuilder wallet import` activates
the wallet. The gateway never sees the key or the password. The tenant's balance reads use
the gateway’s `exploreUrl` (carried in `RHOBUILDER_EXPLORE_URL`), so they do not hit a
node whose explore budget is exhausted.
The password is held only in the studio host process for the session. It is never written
to disk, logged, returned in a response or placed in a URL. **Lock** clears it; restarting
the studio asks for it again. Back up the encrypted wallet file; a backup without the
password is useless, and a backup with the password is a live secret.

## Address and balance

The wallet card shows the REV address and the native REV balance per network:

- **Testnet** — live and gated. The public faucet drips 0.3 REV once per address.
- **Devnet** — local; the in-container validator can fund the address.
- **Mainnet** — unavailable until a live rhovision rholo mainnet profile exists; the card
  shows the refusal and will not fund or deploy.

Balance reads use an exploratory rholang query; they never sign and never need the key.

## Deploy

1. **Plan deploy** for a project inside the workspace. The CLI returns a read-only plan and
   a confirmation token.
2. Review the plan, then **Execute deploy**. The host reuses its own stored plan token and
   runs `deploy execute --wallet` with fixed flags. The CLI decrypts the wallet in its own
   process, signs and applies the existing live gate.
3. The result is a normal `rhobuilder.deploy-execute/v1` envelope. Manifests still land under
   `deployments/` and the project's `deployments/`.

Testnet requires an approved campaign for the exact identity and window, the confirmation
token and a funded address. The signer uses the D-1 genesis-bound preimage and refuses a
missing or mismatched genesis before signing. Mainnet is refused before any HTTP and names
its unmet activation prerequisites. The studio never signs itself, never transfers REV, and
never offers staking or transaction history.

## CLI

```sh
# create (password on stdin, never argv)
printf '%s\n' 'correct horse' | rhobuilder wallet create --password-stdin

rhobuilder wallet status
printf '%s\n' 'correct horse' | rhobuilder wallet unlock --password-stdin
printf '%s\n' 'correct horse' | rhobuilder wallet balance --network testnet --password-stdin

# import an RWallet/MetaMask keystore
printf '%s' '{"password":"correct horse","keystore":{...}}' |
  rhobuilder wallet import --stdin

# fund and deploy through the CLI gate
printf '%s\n' 'correct horse' | rhobuilder wallet fund --network testnet --password-stdin --plan
printf '%s\n' 'correct horse' | rhobuilder deploy execute --project designs/booking \
  --network testnet --wallet .ops/wallet/wallet.json --password-stdin --execute \
  --allow-live --confirm '<token>'
```

`wallet status` is public and needs no password. Every other wallet command reads the
password from stdin. Use `--json` for envelopes. See [Command reference](command-reference.md).
