# State audit and improvement plan

This audit compares the app with the [state model](state-model.md), focusing on the seams
that became visible in public multi-user mode: overlapping sessions, per-user process
lifecycle, OAuth login and an unlocked wallet. Each finding names the clause that closes it
and the test that reproduces the behaviour. All findings below are fixed in this change.

## Method

The inventory covered the public control plane (`deploy/public-hosting/src`), the hosting
launcher (`deploy/hosting/run.sh`), and the DSH plugin's wallet session
(`agents/deepseek/ui`). The browser SPA is a projection and was checked for authority, not
rewritten. Findings were reproduced with deferred fake controllers, fake DSH upstreams and
direct service calls so the interleaving is explicit; no test depends on a sleep race.

The audit also recorded what was already sound: OAuth state is single-use, provider-bound
and state-cookie-bound; a session is created only after identity and registry binding; the
registry writes atomically at 0600; session cookies are signed, HttpOnly and SameSite=Lax;
Host, Origin, verified-identity admission and domain-policy fences are enforced. Those paths are now bound to
`SM-OAUTH-*` and `SM-STORE-001` rather than being left undocumented.

## Findings

| # | Severity | Finding | Clause | Closure evidence |
|---|---|---|---|---|
| 1 | High | Concurrent first requests could both start users. Admission checked only completed records, so `maxActive` was exceeded; two evictions could choose the same idle victim because it was not marked unavailable before shutdown. | `SM-INST-002` | Deferred-start and deferred-stop tests in `lifecycle.test.mjs`; admission reserves starting/retiring records synchronously and marks a victim stopping before awaiting. |
| 2 | High | A request arriving while an instance was stopping could obtain a record that the stop then deleted. `stopAndClear` awaited the controller before removing the entry, while `ensure` returned the stopping entry. | `SM-INST-003`, `SM-INST-004` | Requests hold a generation-bearing lease; stopping clears the cookie and refuses leases; a request during a stop waits and starts a fresh generation. |
| 3 | High | Stopping a user during start did not invalidate the start. Its later completion wrote a ready record after the stop and could leave a running unit untracked. Generations also restarted at 1 after deletion, so a stale completion could match a new record. | `SM-EVT-001`, `SM-INST-001` | Start/stop/reauth are serialized per user; generations are monotonic per user even after deletion; stale starts cannot publish (`a stop during start...`). |
| 4 | High | Reauthentication was not single-flight. Concurrent `401` retries exchanged the same launch token repeatedly, and a slow exchange could overwrite a cookie issued by a newer instance. | `SM-INST-006`, `SM-EVT-001` | One shared exchange per generation; commit requires the same ready record; stale exchange returns no cookie and leaves the newer cookie intact. |
| 5 | High | Signing out removed only the control-plane session. The user's DSH process stayed running with its cached auth cookie and unlocked wallet in memory. Stopping on every sign-out would have broken other tabs/devices. | `SM-SESS-001`–`SM-SESS-004` | Presence is derived from live sessions. Last-session sign-out and expiry stop the instance; another session keeps it alive; control-plane startup stops units left by a previous process because sessions do not survive restart. |
| 6 | High | The wallet unlock was a module-global object holding a shared `Buffer`. Lock zeroed that buffer while a CLI call still used it, and a continuation could read a newer unlock's address and secret. | `SM-WALLET-001`–`SM-WALLET-003` | `wallet-session.mjs` leases snapshot the secret per operation, release zeroes their copy, lock drains held leases (or reports still in use), and unlocks carry an epoch so stale completions cannot commit. |
| 7 | Medium | A launch URL file is a bearer credential that outlives its process. A new unit could be paired with the URL left by the previous process, or a reader could accept a URL for the wrong port. | `SM-LAUNCH-001`–`SM-LAUNCH-003` | The launcher removes the old URL before starting and writes atomically at 0600; the manager captures the previous URL, rejects it as non-fresh, and accepts only a URL with a token on the configured public authority or a loopback address on the allocated port. |
| 8 | Medium | Mutable process state had no declared owner, lifetime or reset rule, and rules were not connected to tests. This is why the races above were invisible. | all clauses | `state/registry.json` declares clauses and cells; `tools/check_state_model.py` enforces document, owner, source-tag and test-tag linkage in both directions. |

## Improvement plan

Implemented in priority order; each item changed the clause status in
`state/registry.json` from proposed to implemented when its evidence landed.

1. **Make lifecycle state explicit and generation-safe.** Add the pure reducer
   (`instance-state.mjs`), serialize controller work per user, reserve capacity before
   awaiting, add leases and monotonic generations, single-flight reauth, and compensate
   failed starts with a stop. Update the server to pass leases instead of separate
   open/close calls.
2. **Tie instance lifetime to principal presence.** Add per-user session counts, stop on the
   last sign-out, reconcile expiry, and stop leftovers on control-plane startup.
3. **Turn the wallet unlock into a capability service.** Add leases, drain-on-lock, epoch
   guards on every unlock commit, and convert balance, fund, deploy and keystore export to
   leases. Lock now reports a busy wallet instead of pretending it zeroed a copy still in use.
4. **Give the launch artifact a single launch identity.** Remove stale URLs in the wrapper,
   require a fresh URL in the manager, and validate scheme, loopback host, port and token.
5. **Make state rules traceable.** Add the specification, registry and checker, add
   interleaving tests, and run the checker and state tests in CI and `make check`.

## Residual boundaries

- The model is executable traceability plus focused concurrency tests, not a machine-checked
  proof; a new state field or async path still needs a clause and a controlled-interleaving
  test.
- In-memory sessions and OAuth transactions intentionally fail closed after a restart, which
  forces users to sign in again. Persisting them would add a new state owner and is out of
  scope.
- A wallet lease's secret copy reaches the CLI child process, so the drain is bounded by the
  CLI timeout rather than by zeroing another process's memory. The lock response stays
  honest when that bound is exceeded.
- Browser component-local state remains out of the authoritative model and is covered by the
  existing UI tests; server responses remain the source of truth after a rejected action.
