# State model

The studio has four kinds of state. Only two of them are authoritative, and every
authoritative fact has exactly one owner. This page specifies those owners, the transitions
that change them, and the evidence that ties each rule to the code and tests. It is an
executable model in the sense that a registry and tagged tests fail when the document, code
and tests drift apart; it is not a mechanized proof.

## Scope and state classes

| Class | Examples | Owner | Authority |
|---|---|---|---|
| Durable domain data | accounts and sessions database, runtime launch setting overrides, account-private encrypted wallet, DSH credential records, designs | the process that writes the file | authoritative on disk (interactive provider keys are memory-only and not durable) |
| Process state | control-plane sessions, OAuth transactions, per-user instance lifecycle, DSH wallet unlock | one long-lived process | authoritative in memory |
| Cross-process resources | systemd units, loopback ports, launch URL/token file | the launcher/supervisor | authoritative by convention and verified by the reader |
| Browser state | open dialogs, drafts, cached catalog, wallet display | the SPA tab | projection only; never authority |

The browser never decides whether a wallet is unlocked, whether an instance is running or
whether a session is valid. Those answers come from the owning process. A stale browser
response is therefore a display problem, not an authority problem.

## Configurations, commands and completions

A configuration is the collection of authoritative records. A **command** changes desired
state synchronously and may request physical work. Physical work finishes later and re-enters
the model as a **completion event** carrying the identity or generation it was issued for.
A transition never waits for a completion and then writes an unchecked result.

Every long-lived record that admits asynchronous work has a generation. A command that
supersedes work advances the generation. A completion whose generation is no longer current
is stale: it must not commit state, and if it created a resource it must compensate for it.

### Shared asynchronous rules

| Clause | Rule |
|---|---|
| **SM-EVT-001** | An async completion may commit only when its owner record and generation are still current. Stale start, stop and reauth completions have no state effect. |
| **SM-EVT-002** | A failed or stale start that may have started a process must stop it before releasing its capacity slot; failure is reported only after compensation. |

The invariant tests interleave deferred controller calls: a stop during a start, a reauth
that finishes after a restart, and a request arriving during a stop.

### Instance lifecycle

Each user has at most one record, absent when stopped. A record has a phase (`starting`,
`ready`, `stopping`), a never-reused generation, a lease count, a cookie and a launch URL.
Physical controller calls are serialized per user. The desired state changes immediately;
the serialized queue preserves physical order.

| Clause | Rule |
|---|---|
| **SM-INST-001** | Commands move `absent → starting → ready → stopping → absent`. A start during a stop is queued behind the stop with a new generation. Generations are monotonic per user, including across record deletion. |
| **SM-INST-002** | Capacity is reserved synchronously before awaiting. Starting and stopping records occupy slots against the hard `maxActive` limit. Only a ready instance with no leases is evictable, and eviction marks it unavailable before awaiting shutdown so two admissions cannot choose the same victim. |
| **SM-INST-003** | At most one physical start/stop operation runs per user at a time. A stop marks the record stopping immediately and queues its controller call behind any in-flight start. |
| **SM-INST-004** | Stopping advances the generation immediately, clears the cached cookie and launch URL, and refuses new leases. Connections already holding a lease may finish against that instance but cannot be renewed into a new generation. |
| **SM-INST-005** | An idle sweep stops only a record that is ready, has zero leases and is still at the observed generation when it is marked stopping. An open HTTP or WebSocket request holds a lease and prevents the stop. |
| **SM-INST-006** | Reauthentication is one shared operation per instance generation. Its exchanged cookie is committed only if the instance is still ready in that generation; a stop or restart discards it. |

`SM-INST-002` and `SM-INST-006` are checked with simultaneous deferred calls, not timing
guesses. The pure reducer is tested separately from the controller adapter.

### Sessions and presence

A browser session is a control-plane record created only by a completed sign-in. A principal
may have several sessions (tabs or devices). Presence is derived from live sessions; it is
not stored on the instance record.

| Clause | Rule |
|---|---|
| **SM-SESS-001** | Signing out removes only the session presented by the request. Other sessions for the same principal remain valid. |
| **SM-SESS-002** | When the last live session for a principal ends, the control plane stops that principal's instance, which clears its cached DSH cookie and its in-memory wallet unlock. With another session still live, the instance stays running. |
| **SM-SESS-003** | Session expiry follows the same presence rule during the periodic reconciliation pass. |
| **SM-SESS-004** | Sessions are durable in the account database, but control-plane startup still stops every account's unit before opening the listener and clears cached DSH cookies. A previous process therefore cannot leave an unlock or stale instance credential attached to a live session; the next authenticated request starts a fresh instance. |

The default sign-out is therefore per browser session. Stopping the instance when the last
session ends is what makes the wallet lock and DSH auth cookie disappear; there is no separate
cross-process wallet-lock call.

### OAuth transactions

| Clause | Rule |
|---|---|
| **SM-OAUTH-001** | An OAuth transaction is a single-use, provider- and browser-bound record. Every callback consumes it before code exchange, so a replay, a wrong provider or a missing/expired state cookie has a terminal failure and no session. |
| **SM-OAUTH-002** | A session is created only after code exchange, verified identity, account admission and subject binding succeed. A first verified login creates an account automatically or binds an imported account's provider subject once; disabled or conflicting identities are refused and failures leave no session. |

Host, Origin, domain-policy, verified-email, subject/email-conflict and account-status
checks are part of the same transition and are covered by the same tests.

### Launch artifact

The per-user launcher writes one bearer launch URL to a 0600 file. That file is cross-process
state and belongs to one launch only.

| Clause | Rule |
|---|---|
| **SM-LAUNCH-001** | A previous URL is removed before a new process can publish and is captured as the previous value before start. A launch URL equal to the previous value is not fresh and is not accepted. |
| **SM-LAUNCH-002** | The URL is written to a temporary file at mode 0600 and renamed into place, so a reader sees either no URL or a complete one. |
| **SM-LAUNCH-003** | The control plane accepts only an `http`/`https` URL with a non-empty token whose host is either the configured public authority or a loopback address on the user's allocated port. The token is exchanged over the allocated loopback port; the advertised host is not connected to. Anything else is discarded and the start times out. |

### Wallet secret

The DSH plugin process owns the encrypted file and the in-memory unlock. The unlock is a
capability, not a boolean. Operations receive a lease containing a private copy of the
secret for one CLI call. Locking is a drain: it blocks new leases, waits for held leases, then
zeroes and forgets the master secret.

| Clause | Rule |
|---|---|
| **SM-WALLET-001** | Every operation acquires a lease. The lease snapshots the secret and address at acquisition; callers never reread a shared buffer across awaits. Releasing the lease zeroes its copy. |
| **SM-WALLET-002** | Locking and committing an unlock advance the epoch. A CLI completion that started before a lock or another unlock cannot commit an unlock into newer state. |
| **SM-WALLET-003** | Lock rejects new leases immediately, drains held leases and then clears the master. If the drain times out it must report the wallet still in use, not claim the secret was zeroed. A copy passed to a child process is bounded by the CLI timeout. |

No response, log, error or browser projection contains the password, key or ciphertext
(except the explicit encrypted-keystore export).

### Durable storage

| Clause | Rule |
|---|---|
| **SM-STORE-001** | Accounts, unique identity bindings, port allocation and sessions are committed transactionally in a 0600 SQLite database; per-account runtime config is written via a 0600 temp file and atomic rename. Readers never observe a partial account, duplicate subject/email binding or session from a failed write. |
| **SM-SET-001** | Only allowlisted typed runtime launch settings are stored as overrides in the account database; every request resolves the override first and falls back to the public config default, and reset deletes the override row. |
| **SM-FEED-001** | Feedback messages live in the account database. One solved proof of work stores at most one message; per-address, hourly and total limits are checked in the same step as the insert, and a full inbox refuses new messages instead of dropping old ones. |

Derived displays (balances, readiness, wallet address after unlock) are computed from the
authoritative record and are not stored alongside it.

## Traceability and tests

`state/registry.json` lists every clause with its owner file and exported symbol, bound
tests and declared mutable cells (owner, lifetime, reset rule). Tests and source carry
`@state:SM-…` annotations adjacent to the test or implementation. `tools/check_state_model.py`
checks, in both directions:

- every document clause is registered and every registered clause appears here;
- every owner file and symbol exists;
- every tagged test is bound to that clause, and every bound test carries the tag;
- implemented clauses have at least one test;
- every declared state cell names an existing file and symbol.

The checker proves linkage, not behaviour. Behavioural evidence is the deferred-controller
tests for instance admission, stop/start, reauth and sweep; the session presence tests; the
launcher artifact test; and the wallet lease/lock/epoch tests. `make state-check` runs the
checker. The model is deliberately limited to authoritative state; component-local browser
state remains covered by the UI tests.

The audit that motivated these clauses and the implemented fixes is in
[State audit and improvement plan](state-audit.md).
