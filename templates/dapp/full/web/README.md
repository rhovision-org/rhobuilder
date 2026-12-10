# Web client

Scaffold: a minimal React/Vite shell with a **read-only** wallet access panel.

The panel can connect an injected EIP-1193 wallet (MetaMask or Brave), derive the matching
rholo REV address from the Ethereum account, read the native REV balance and request test
REV from the testnet faucet. It handles `accountsChanged`, keeps the rholo network selector
separate from the EVM chain, and reports `requesting → accepted → waiting → funded` (or a
timeout/rate-limit retry).

It does **not** sign rholo deploys. rholo's D-1 signature is DER secp256k1 over
BLAKE2b-256 of a genesis-bound preimage; MetaMask/Brave `personal_sign` and
`eth_signTypedData` produce a different (EIP-191/712) signature. Signed writes remain
CLI-only with the encrypted local wallet, as the signed-write rules in
`../common/AGENTS.md` require. The scaffold does not hold or import keys.

Optional configuration (defaults mirror `../common/configs/testnet.json`):

```sh
cp .env.example .env
# VITE_RHOLO_NODE, VITE_RHOLO_EXPLORE, VITE_RHOLO_FAUCET, VITE_RHOLO_NETWORK
```

```sh
npm install
npm run dev
npm run test
npm run build
```
