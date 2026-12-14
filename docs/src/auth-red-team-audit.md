# Auth red-team audit

This is the red-team review behind the [auth process model](auth-process-model.md). It was
run as three independent lenses — control-plane process state, browser-visible auth
surface, and test-regime false confidence — and each finding is stated as a trace a
principal or administrator can execute. Fixes are in this change; the model clauses and
tests named below are the closure evidence.

## Findings

### Critical

**A-1 — Cross-principal instance reuse after remove/re-add.** `admin user remove alice`
deleted only the registry row; the unit and in-memory instance record stayed alive. Adding
`alice` again with another email reused the same Unix account/home/unit, and a new session
keyed only by the string `alice` acquired the old generation and injected the old DSH cookie.
The new principal received chats, provider key and wallet of the old one.
*Closed by* `SM-IDENT-001`: persisted identity epochs, epoch-bearing sessions and instance
records, epoch validation on every request/lease, and a same-id remove/re-add test.

### High

**A-2 — DSH restart caused an unrecoverable sign-in loop.** DSH rotates its launch token and
auth cookie on restart, but `reauth` re-exchanged the cached launch URL forever. `/login`
then saw the still-valid control session, redirected to `/`, and `/` returned 401 again.
*Closed by* `SM-RECOVER-001` and `SM-AUTH-002`: a failed reauth retires the generation,
restarts one fresh instance, returns a fresh cookie or invalidates the control session so
`/login` cannot loop.

**A-3 — Raw DSH auth text leaked through several owners.** DSH's fallback authorizes
`/index.html` as well as `/`, but the plugin registered only `/`; a token on `/index.html`
was rejected. The entry handler relayed non-401 denial bodies and `readResource` failures,
and the public proxy piped the second upstream 401 (HTTP and WebSocket) unchanged.
*Closed by* `SM-AUTH-001`–`SM-AUTH-004`: one entry handler for both paths, canonical token
redirect, normalization of every denial/read failure/upstream 401, and structured API
failures for thrown admission.

**A-4 — Revocation was not immediate.** `admin disable|remove` changed the registry but left
sessions, leases, WebSockets and the DSH process (with cached cookie and possibly unlocked
wallet) running until TTL.
*Closed by* `SM-IDENT-001` plus admin epoch bumps and unit stop; the control-plane presence
pass invalidates stale sessions and stops units without a live session.

### Medium

**A-5 — Presence reconciliation raced a new login.** The pass snapshotted active users and
later stopped an instance whose session was created after the snapshot.
*Closed* by re-reading live sessions immediately before the synchronous stop mark and
epoch-purging stale sessions first.

**A-6 — Browser auth state was an unregistered machine.** There was no guaranteed mount
probe, capacity `503 busy` was classified as `asleep` and lost `accountUrl`, non-health 403
was labelled signed-out, a throwing `admit` could hang an API request, and other tabs were
not told about sign-out/expiry.
*Closed by* `SM-UI-001` and `SM-AUTH-004`: explicit busy/refused classification, config
preservation, mount probe, structured admission failure and BroadcastChannel sign-out sync.

**A-7 — Tests proved linkage, not the user path.** The entry test mocked `authorizeIndex`
and only exercised `/`; real DSH was authenticated before any check and only called JSON;
proxy had no direct tests; no browser ran; checkers required tags but not counterexamples;
the real smoke used a fake helper and never checked entry/WS/restart.
*Closed by the layered regime below*: negative entry/proxy tables, real-DSH route checks
including `/index.html`, raw-text guards, identity/recovery interleavings, and a real
browser entry check in the required real-hosting job.

### Defense-in-depth backlog

Google OIDC nonce validation, trusted-proxy address handling for the login limiter, and
real-DSH contract fixtures for `authorizeIndex`/`admit`/`isTrusted` remain tracked against
the same model; they do not change the user-visible observations above.

## Test regime and gates

- **L0 model/contract:** `tools/auth_model.py` and `state/auth-traces.json` plus tagged
  unit tables. Every implemented auth clause needs a bound test and a counterexample.
- **L1 real DSH:** `tools/public_host_smoke.py` now drives real `/`, `/index.html`, token
  redirects, bad tokens, the real `dsh-auth-*` cookie contract and Host refusal before the
  authenticated OAuth/catalog checks.
- **L2 real browser:** the browser entry check opens the real stack in a browser and
  asserts the visible sign-in text and absence of the raw phrase.
- **L3 fault/interleaving:** proxy double-401 and WebSocket 401 tests, identity epoch
  remove/re-add, rotated-token restart and presence checks.
- **L4 mutation/CI:** the real-DSH and browser checks are part of required jobs; a guard
  mutation must make its bound test fail.

## Dispositions

All high and critical findings are fixed with tests in this change. The low
defense-in-depth items are explicit follow-ups rather than silent assumptions; the model
clauses cover their state behavior even while the implementation hardening is scheduled.
