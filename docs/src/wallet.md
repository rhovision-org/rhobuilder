# Wallet and deploys

rhobuilder needs two local keys:

1. a **model-provider API key** for the studio's agent, and
2. a **REV deploy wallet** for testnet (and eventually mainnet) deploys.

The startup dialog asks for both. The API key follows the DSH credential-store path
([Studio tour](ui.md)); the wallet is encrypted and stays on the machine. The executable
model — phases, network matrix and bound tests — is [Access model](access-model.md).
In public hosting each signed-in user gets their own isolated DSH instance and workspace,
so the encrypted wallet, its password and its funding are per-user; OAuth sign-in never
supplies the wallet or the model-provider key ([Public multi-user hosting](public-hosting.md)).

## Create or import the wallet

Open the startup dialog or **Studio → Deploy wallet**:

- **Create**: choose a password of at least 8 characters. The wallet is generated locally
  and stored at `<workspace>/.ops/wallet/wallet.json` with mode 0600.
- **Import**: load an RWallet/MetaMask Web3 v3 keystore plus its password, or paste a
  32-byte private key and choose a new password. Every import path requires a password of
  at least 8 characters. The imported key becomes the deployer; the remaining ops roles a
  deploy needs are generated locally.

The private key is never written in plaintext. The wallet file is a scrypt/AES-128-CTR
encrypted bundle with a keccak MAC. New wallets use scrypt `N=2^17, r=8, p=1`; lower-cost
legacy wallets remain readable and are re-encrypted atomically with the stronger parameters
after a successful unlock. The address stored beside the ciphertext is only displayed after
an unlock verifies the password; treat a locked wallet's sidecar as a hint.

The password is held only in the studio host process for the session. It is never written
to disk, logged, returned in a response or placed in a URL. **Lock** clears it; restarting
the studio asks for it again. Memory zeroization is best effort in the Node and browser
runtimes; short-lived decrypted buffers are cleared after use where the runtime permits. Back up the encrypted wallet file; a backup without the
password is useless, and a backup with the password is a live secret.

## Connect MetaMask or Brave (read-only)

The wallet card can connect an injected browser wallet. It calls only
`eth_requestAccounts`: it never signs and never receives a private key. rholo uses the
same secp256k1 keys as Ethereum, and an Ethereum account maps directly to a REV address
(`00000000 || keccak256(eth)` plus a BLAKE2b checksum, base58), so the card shows the
matching REV address and balance and can request the testnet faucet for it. The network
selector is the rholo network; it is separate from the extension's EVM chain.

The connection is **read-only**. rholo's D-1 deploy signature is DER secp256k1 over
BLAKE2b-256 of a genesis-bound preimage; MetaMask and Brave produce EIP-191/712 signatures
instead, so they cannot sign a rholo deploy or move REV. Deploying still requires the
encrypted local wallet. If you want the connected account to deploy, export its private
key from the extension once and import it; the sign-in handoff verifies that the key derives
the tenant address before it replaces the wallet. A manual `/import` does not compare the
key against a separately connected browser account.

## Generated test wallet and backup

**Create test wallet & get test REV** creates a fresh local wallet, requests a browser save
of a standard single-key Web3 v3 keystore for the deployer key (encrypted with the wallet
password), and then requests the selected network's faucet. Browsers with the File System
Access API show a save dialog and report a verified save; the anchor fallback cannot confirm
a blocked download, so it says "download requested" and keeps the **Download encrypted
keystore** button. The file contains only ciphertext; without the password it is useless.
The card then shows
<!-- spec:PR-FAUCET -->
`requesting → accepted → waiting for the balance → funded`, with Cancel and Retry when the
wait times out or the faucet is rate-limited. A faucet drip is not a deploy: it does not
need an approved campaign, though the public faucet still drips once per address and
applies its own rate limits.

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

A testnet **deploy** requires an approved campaign for the exact identity and window, the
confirmation token and a funded address. (The testnet faucet does not; it is a free
one-drip funding request.) The signer uses the D-1 genesis-bound preimage and refuses a
missing or mismatched genesis before signing. <!-- spec:PR-MAINNET --> Mainnet is refused before any HTTP and names
its unmet activation prerequisites. The studio never signs itself, never transfers REV, and
never offers staking or transaction history.

## CLI

```sh
# create (password on stdin, never argv)
printf '%s\n' 'correct horse' | rhobuilder wallet create --password-stdin

rhobuilder wallet status
printf '%s\n' 'correct horse' | rhobuilder wallet unlock --password-stdin
printf '%s\n' 'correct horse' | rhobuilder wallet balance --network testnet --password-stdin

# read-only address derivation and balance (no key)
rhobuilder wallet address --eth 0x041e1eec23d118f0c4ffc814d4f415ac3ef3dcff
rhobuilder wallet balance --network testnet --address 1111...

# import an RWallet/MetaMask keystore
printf '%s' '{"password":"correct horse","keystore":{...}}' |
  rhobuilder wallet import --stdin

# one-click testnet faucet for any address, and the local wallet
rhobuilder wallet fund --network testnet --address 1111... --plan
rhobuilder wallet fund --network testnet --address 1111... --execute --allow-live --confirm '<token>'
printf '%s\n' 'correct horse' | rhobuilder wallet fund --network testnet --password-stdin --plan

# export the deployer key as a standard V3 keystore (ciphertext only)
printf '%s\n' 'correct horse' | rhobuilder wallet export-keystore --keystore-out backup.json --password-stdin

# deploy through the CLI gate
printf '%s\n' 'correct horse' | rhobuilder deploy execute --project designs/booking \
  --network testnet --wallet .ops/wallet/wallet.json --password-stdin --execute \
  --allow-live --confirm '<token>'
```

`wallet status` and `wallet address` are public and need no password. Address-only
`balance`/`fund` also need no password; commands that use the local wallet read the
password from stdin. Use `--json` for envelopes. See
[Command reference](command-reference.md).

The studio host calls the binary the launcher selects. If
`./launch-local.sh --check --json` warns that `target/release/rhobuilder` is stale,
rebuild it with `cargo build --release -p rhobuilder-cli`, or pass a fresh
`--rhobuilder target/debug/rhobuilder`. Never commit a binary.
