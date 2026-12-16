# User key security

This chapter is normative for model-provider API keys and deploy-wallet secrets. It
tightens the [Security model](security.md), [Studio contract](studio-spec.md) and
[Wallet](wallet.md) for interactive and hosted use.

## Key classes

- **Provider API key** — authenticates model-provider requests.
- **Wallet key material** — the encrypted deployer/ops keys in `wallet.json` and the
  password that unlocks them.
- **Service secrets** — OAuth client secrets, public-session secrets, DSH launch tokens
  and DSH auth cookies.
- **Local automation key files** — explicit `--keys`/baseline keygen files for disposable
  devnet or testnet work; these are plaintext key files and are never used for interactive
  provider credentials.

## Invariants

<!-- spec:KS-1 -->
**KS-1 — Interactive provider keys are memory-only.** In an interactive studio they exist
only in the trusted studio process after browser submission. They MUST NOT be written to
`.credentials.yaml`, any other file, browser `localStorage`/`sessionStorage`/IndexedDB,
URLs, logs, errors, diagnostics, child environments or crash dumps. Page refresh, process
restart, explicit lock, or leaving the studio clears the key and requires re-entry. A
browser-stored provider-key mode is forbidden.

<!-- spec:KS-2 -->
**KS-2 — Agent tools cannot read credentials.** Agent roles may request ordinary model
calls through the trusted studio path, but MUST NOT read key material, call the credential
service, choose a provider destination or supply authentication headers. Provider keys are
never placed in a file or environment reachable by an agent sandbox. The file/search guard
allows only contained workspace reads and denies process, home, `.ops`, credential and
security-record paths; bash keeps its PID namespace and the DSH process disables core dumps
and hides process metadata. The boundary is a process capability property, not a prompt
instruction.

<!-- spec:KS-3 -->
**KS-3 — Credential transit is explicit and non-persistent.** Credential entry is
authenticated and encrypted in transit. The public control plane MUST NOT persist, log or
retain provider keys or wallet passwords. Where the control plane transiently proxies a
request body it MUST name that boundary in the security model, never log the body, and
pass the secret only in memory. Interactive launches MUST NOT ingest provider keys from
environment variables or `.env` files.

<!-- spec:KS-4 -->
**KS-4 — Persistent credentials are opt-in and policy-gated.** Headless or unattended
hosting MUST use an explicit `--provider-key-source env:NAME`, `fd:N` or `stdin`; implicit
environment, `.env` and DSH credential-file keys are refused. The launcher consumes the
source, removes it from the child environment and delivers it once over a private Unix
socket to DSH process memory. A hosted persistent source additionally requires an approved
`changes/security/` record (`--provider-key-approval`) and the systemd-stdin backend:
systemd opens a root-owned `0600` secret file via `StandardInput=file:` so the service
user and agent tools never have a readable path; the env file carries only the source mode
and record path. An ordinary provider-key file in a user's home is not a qualifying
backend. Enabling persistent mode MUST be revocable by locking/clearing the credential.

<!-- spec:KS-5 -->
**KS-5 — Wallet cryptography and policy are pinned.** Create and every raw-key import
enforce the same password policy; keystore imports use the supplied password and reject
weak new-wallet passwords. New wallets use scrypt with a tested lower bound
(`N=2^17, r=8, p=1` as the current baseline), bounded parameters before allocation,
versioned parameters and pinned test vectors. Existing lower-cost wallets remain readable
and are re-encrypted atomically after a successful unlock. Wallet deletion MUST delete
only validated owned paths and report failure truthfully.

<!-- spec:KS-6 -->
**KS-6 — Service secrets stay file-bound and validated.** OAuth/session secrets come from
owner-only files or inline secrets in an owner-only config; environment-file fallbacks are
not accepted. OAuth token exchange validates client id, secret and redirect URI; unused
nonce claims are removed. Per-user service units MUST NOT write shared served trees, and
the root instance helper validates env-file ownership and mode.

<!-- spec:KS-7 -->
**KS-7 — Security claims are machine-bound.** `spec/security.json` binds each KS
invariant to code owners, negative tests/checks and either evidence or a dated owned gap.
`make spec-check` fails on an unclassified file, an unresolved owner/test, or a claim
without evidence or a gap. Security-sensitive changes require a management-of-change
record under `changes/security/`.

## Launch secret delivery and hosted persistent backend

Interactive web keys come only from the setup dialog. For headless or policy-gated hosted
runs, the launcher requires an explicit source:

- `env:NAME` reads the variable once, then removes it before spawning DSH.
- `fd:N` reads an inherited descriptor and closes it.
- `stdin` reads one line from a pipe.

The launcher starts a private `0700` directory with a one-shot Unix socket, serves the
secret to the DSH plugin when it connects, and removes the socket immediately. The key is
never in argv, DSH environment, files or logs. DSH holds it in process memory through the
credential seam; a restart or lock clears it.

For a hosted persistent key, an operator provisions a root-owned `0600` secret file and a
systemd drop-in:

```ini
[Service]
StandardInput=file:/var/lib/rhobuilder-public/accounts/<account>.provider-key
```

The non-secret env file sets `RHOBUILDER_PROVIDER_KEY_SOURCE=stdin` and
`RHOBUILDER_PROVIDER_KEY_APPROVAL=/opt/rhobuilder/changes/security/<record>.md`. Before
starting the unit, validate the deployment with `python3
tools/check_provider_credential.py --secret-file ... --env-file ... --drop-in ...
--approval-record ...`. The approval record must be `Credential-affecting` and name the
security and release approvers.

## Residual risks

The OS, root, physical memory access, swap/hibernation and a compromised browser origin are
outside the app boundary. A page script that reads the key input before submission can
capture the key; CSP/XSS defenses and a trusted origin remain required. The studio does not
claim protection from a compromised provider or model vendor. Zeroization is best effort in
managed runtimes. Headless/automation keys remain as strong as their explicitly chosen
persistent backend.
