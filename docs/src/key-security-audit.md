# User key security red-team audit

This audit was run as three lenses — provider-key lifecycle, wallet/secret handling, and
hosting/change controls — against the specification and code. The target is memory-only
interactive provider keys, explicit transit boundaries, stronger wallet cryptography and a
management-of-change gate. Detailed findings are tracked in `docs/src/key-security-audit.md`
and `changes/security/2026-12-15-key-security.md`.

## Findings

| ID | Severity | Finding | Disposition |
|---|---|---|---|
| K-1 | Critical | Agent roles mount bash/fs tools; the Linux sandbox only restricts writes, so the plaintext DSH credential file was agent-readable. | **Fixed:** provider refs are memory-only and legacy file refs are purged; a fail-closed file/search guard restricts tools to contained workspace reads; process/core-dump hardening is in units/wrappers; the real-DSH key-boundary canary passes. |
| K-2 | High | The public control plane buffers request bodies, so provider keys and wallet passwords transit it despite "no keys pass through" wording. | **Spec corrected and tested:** the transient in-memory proxy boundary is named in the spec; process/body log canaries assert no persistence or leakage. Direct-to-instance entry is a future architecture improvement, not an open ledger gap. |
| K-3 | High | Interactive local launches accepted provider keys from env/`.env`; provider refs were scrubbed only in hosted mode. | **Fixed:** interactive web launches scrub declared provider refs from the child environment, ignore env/`.env` through the memory seam, and `.env` is gitignored. |
| K-4 | High | Wallet scrypt cost was `N=2^14` below the v3/OWASP baseline; raw-secret import accepted a 1-character password; cost was unpinned. | **Fixed:** `N=2^17`, bounded parameters, weak-password rejection on import, migration and pinned tests. |
| K-5 | Medium | Wallet secrets transit browser/HTTP/host/stdin without consistent zeroization; `--delete-home` was a no-op; docs overclaimed address verification; plaintext `--keys` output was undisclosed. | **Fixed within the runtime limits:** delete-home is implemented with path containment and tests; decrypted/derived buffers are cleared where practical; wallet/KDF/plaintext/related-address disclosures are corrected. Zeroization is documented as best effort. |
| K-6 | Medium | Mock OAuth IdPs did not verify client secret/redirect; Google nonce was decorative; env secret fallback bypassed 0600 file checks. | **Fixed:** mock/real smoke IdPs validate client credentials and redirect presence; unused nonce removed; env secret fallbacks removed. |
| K-7 | Medium | Per-user units had a shared writable `docs/book` path; instance helper trusted env-file contents without mode/owner checks. | **Fixed:** shared write path removed; unit artifact checks assert no shared served path; helper requires 0600 and root ownership in production. |
| K-8 | Medium | `access/intent.json` still said secrets live in the DSH 0600 store; no security ledger/MoC gate covered key changes. | **Fixed in this change:** access metadata updated, `spec/security.json`, `spec/sources.json`, `security-change-check` and a security change record added. |
| K-9 | High (ops) | The working checkout has live ignored keys in `.dsh-home`/`.ops`; whole-tree archives can capture them. | **Operational warning:** `.env` ignored; documentation requires excluding ignored homes/keys from archives; no secrets were committed. |

## Closure

The critical agent-read path is closed by memory-only provider credentials, the workspace
read guard, process hardening and the required real-DSH key-boundary canary. Headless and
hosted persistent sources are explicit, approval-gated and delivered over the one-shot
socket; systemd-stdin is validated before deployment. `spec/security.json` reports every KS
claim bound with zero owned gaps. Residual host-level risks remain as listed in
[User key security](key-security.md), not as silently mitigated claims.
