# Third-party notices

`rhobuilder` is AGPL-3.0-only.

## DeepSeek Harness

DeepSeek Harness (DSH) is MIT-licensed. It is a runtime dependency only; no DSH source is
vendored. The plugin and launcher patterns are adapted from the azoth DSH integration
(`PatrickMockridge/azoth`, branch `dsh-integration`, commit `8b7810ee`), which is
AGPL-3.0-or-later. The adapted code remains under rhobuilder's AGPL-3.0-only licence, as
permitted by the "or later" option.

## ALTCHA

`docs/src/vendor/altcha/altcha.min.js` is the unmodified `dist/main/altcha.min.js` from the
npm package `altcha` 3.9.1 (MIT, Copyright (c) 2023-2026 Daniel Regeci, BAU Software s.r.o.).
The licence text is next to it. It draws the spam check on the feedback form.

## RhoApp Lean library

`formal/lean/RhoApp` is extracted from r-share's `spec/lean/RShare/Basic.lean` and
`Linear/{Cell,Protocol,Deploy,Concurrency}.lean` at commit `7114acba` (AGPL-3.0-or-later).
Theorem statements are unchanged; only the namespace and imports were generalized. Each
file carries an origin notice.

## Wallet keystore

`crates/rhobuilder-chain/src/wallet.rs` ports the Web3 Secret Storage v3 encryption from
r-cash's `crates/rcash-wasm/src/keystore.rs` at pinned commit `49b441d` (AGPL-3.0-only):
scrypt, AES-128-CTR and a keccak MAC. The wallet UX (create/import, address, balance,
faucet) follows the `r-wallet` project. The ported code remains under rhobuilder's
AGPL-3.0-only licence.

## Sibling rhovision repositories

The registry references r-cash, r-sure, r-gen, r-share, r-print and r-bridge by pinned
commit. Templates and gates that copy material from a sibling carry a per-file origin
marker naming the source repo, commit and licence. Sibling repositories are
AGPL-3.0-or-later; the compatibility basis is recorded per vendored file.

No sibling repository is modified by rhobuilder.
