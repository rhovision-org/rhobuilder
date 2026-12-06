# Mainnet

There is **no live rhovision rholo mainnet**. `registry/networks/mainnet.json` has a null
endpoint and genesis, `status: unavailable` and `deploy: refused`. Every mainnet command
refuses before any HTTP request.

The activation gate makes that refusal specific. It is file-only: it never contacts a node
and can never enable a write.

```sh
rhobuilder --json registry activation --network mainnet
```

The command exits 1 while any prerequisite is unmet and lists each one with a detail and a
next step. A plan or deploy on mainnet returns `MainnetRefused` with the same names.

## Prerequisites

`registry/networks/mainnet.activation.json` declares the order. The checker recomputes each
state from committed files:

| Id | Met when |
|---|---|
| `network-profile` | `mainnet.json` names a non-empty endpoint, network id, shard and a 64-hex block-zero genesis |
| `identity-qualified` | the profile's `observed` identity matches and a read-only probe record exists |
| `client-release` | `networks/mainnet.release.json` exists with a 40-hex source SHA, 64-hex binary SHA-256 and the same identity |
| `signing-sdk` | the activation and release name `domainV1` and the required D-1 SDK revision |
| `http-admission` | the release records `httpAdmission.status: live` with an evidence URL |
| `verified-roots` | all five roots in `install/mainnet.json` are verified with finalized evidence from the current genesis |
| `approved-campaign` | `campaigns/mainnet.json` is approved, current, in scope and pinned |
| `operator-activation` | the campaign records `approvedBy`, `approvalReference` and `approvedAt` |

## Activating the profile

This is deliberately not automatic:

1. Complete every prerequisite with evidence; `registry activation` reports
   `readyToActivate: true`.
2. Record a reviewed decision to activate mainnet, naming the operator and the evidence.
3. Change `mainnet.json` to a live/gated profile in a **separate reviewed commit**. The
   live gate (`--allow-live`, confirmation token, stage gate, campaign) still applies.
4. `registry-check` fails a profile flip while the checklist is incomplete
   (`PrematureActivation`).

No step in this repository creates a mainnet network, endpoint or validator set. Those are
external prerequisites.

## What this does not do

- It does not create, fund or operate a mainnet.
- It does not auto-approve a campaign or auto-flip the profile.
- It does not weaken `--allow-live`, the confirmation token, the stage gate or the wallet
  boundary.
- It does not make mainnet writes possible today.

See [Public testnet](baseline.md), [Wallet and deploys](wallet.md) and
[Security model](security.md).
