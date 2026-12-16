# Auth process model

This page models authentication and authorization as interacting processes. It is the
normative description of **what a browser is allowed to observe** and how principal
identity, revocation and recovery travel through the system. The state and lifecycle model
is in [State model](state-model.md); the findings that motivated this model are in
[Auth red-team audit](auth-red-team-audit.md).

## Processes and channels

```text
B  browser tab / SPA             C  public control plane
R  account database              I  instance supervisor (control plane side)
D  DSH process + rhobuilder UI   O  OAuth provider
A  administrator CLI             P  reverse proxy (TLS termination)

Channels
  nav(B,D)        navigation / entry request
  tok(B,D)        launch token on the root URL
  ck(B/D)         dsh-auth-* cookie
  sess(B,C)       rb_public_session cookie
  oauth(B,C,O)    code + state + PKCE
  reg(R)          identity epoch, subject, enabled
  ctl(I,D)        serialized start/stop/url/re-auth calls
  up(C,D)         upstream HTTP / WebSocket request and response
```

A configuration is the tuple of live sessions, account identities (with epochs), instance
records (generation + identity epoch), leases, and browser projections. A **command** changes
desired state; a **completion** re-enters with the generation/epoch it was issued for and
has no effect when that token is stale. The process is the parallel composition of `B`, `C`,
`R`, `I`, `D`, `O`, `A` and `P`; a browser experiment is a trace of commands and completions
and the observations returned to `B`.

## Observations

`B` may receive only:

1. authenticated studio content;
2. the branded **Sign in required** page with the environment's recovery action
   (launcher link, private-hosted link, or public `/login`);
3. an HTML refusal that names a Host/Origin problem and how to open the configured address;
4. structured `signed-out`, `refused` or `busy` JSON for an API call;
5. the SPA's signed-out/refused/busy notice with an action.

DSH's own authentication prose (`dsh web authentication required…`) is not an allowed
observation on any browser-visible channel. It is an internal upstream value that each owner
must consume and replace.

## Clauses

### Entry projection

| Clause | Rule |
|---|---|
| **SM-AUTH-001** | Every DSH index entry path (`/`, `/index.html`) uses one entry handler. Any denial from `authorizeIndex` or `readResource`, including a non-401 status, a no-write denial, an untrusted Host or an index read failure, is projected as one of observations 2–3; an upstream body is never relayed. |
| **SM-AUTH-003** | A launch token on a noncanonical entry path is redirected to canonical `/?token=…` on a trusted Host before DSH exchanges it. An untrusted Host is refused before any redirect. |

### Boundary normalization

| Clause | Rule |
|---|---|
| **SM-AUTH-002** | Every upstream 401 at the public proxy — first attempt, retry exhaustion and WebSocket upgrade — is normalized to the control plane's own observation (navigation redirect/page or structured signed-out JSON). An upstream 401 body is never forwarded. If reauthentication cannot recover, the control session is invalidated so `/login` cannot redirect back into the same failure. |
| **SM-AUTH-004** | A connection admission API that throws fails closed as structured `signed-out` (or `untrusted-origin` for 403) on API routes, and as a sign-in page on docs/entry routes; it never leaves a request hanging. |

### Identity and revocation

Accounts carry a monotonically increasing **identity epoch** per account id. Sessions and
instance records carry the epoch they were created under. An epoch changes when an account
is disabled or enabled, and the account epoch ledger survives removal so re-adding the same
id never reaches an old instance or cached DSH cookie. New accounts use fresh random ids
and start at their ledger epoch.

| Clause | Rule |
|---|---|
| **SM-IDENT-001** | A request whose session epoch differs from the account epoch is rejected as signed-out, and the principal's cached instance record is retired before any new principal can acquire it. No trace with an epoch mismatch yields authenticated content or a lease. |

### Recovery

| Clause | Rule |
|---|---|
| **SM-RECOVER-001** | If a reauth exchange fails because DSH rotated its launch token, the supervisor invalidates the old generation, stops the unit, starts one fresh generation with a fresh URL and returns the fresh cookie. Recovery is bounded by the proxy's single retry; if it fails, the control session is invalidated and the browser gets an actionable sign-in observation, not a redirect loop. |

### Browser projection

| Clause | Rule |
|---|---|
| **SM-UI-001** | The SPA's auth phase is a reduction over server responses, not a display of arbitrary body text: `idle`, `checking`, `signed-out`, `asleep`, `busy`, `offline`, `unreachable`, `refused`. A capacity 503 (`code: busy`) is retryable and never becomes a sign-in loop. A 401/403 without a wallet-specific kind is classified from status and code, and sign-out/expiry is broadcast to other tabs. |

## Named traces

The machine-readable traces live in `state/auth-traces.json` and are checked by
`tools/auth_model.py` together with a bounded enumeration of action sequences. The traces
include:

- bare `/` and `/index.html` with no cookie, an invalid cookie and a bad token;
- a valid token on `/index.html` (canonical redirect, then cookie);
- a retried proxy request whose second upstream response is also 401;
- a WebSocket upgrade answered 401 by DSH;
- DSH restart rotating its launch token while a session is live;
- `remove` then `add` of the same user id with a different principal, followed by a
  fresh login (the old session is rejected first);
- `disable` with a live session and an open WebSocket, followed by a WebSocket attempt;
- a session created between presence snapshots;
- cookie expiry and an admission API that throws, failing closed;
- a stale reauth completion after DSH restart, which has no effect.

The executable model enumerates bounded command/completion traces and asserts each named
predicate: `NoRawAuthText`, `ActionableFailure`, `IdentityBinding`, `NoCrossPrincipal`,
`ImmediateRevocation`, `RecoveryTerminates` and `StaleCompletionNoEffect`.

## Test obligations

A clause is not implemented until its bound tests exercise the real boundary it names:
model/contract tests for every transition and negative observation; real-DSH route tests
for entry, token, restart and revoke paths; and real-browser tests for the visible result.
`tools/check_state_model.py` requires a bound, tagged test and a counterexample for each
implemented clause; the real and browser jobs are required merge gates.
