# Harness

Scaffold. The devnet smoke deploys `contracts/src/*.rho` through the devnet's funded
validator key with `rnode deploy --private-key-path` inside the container, then asserts
each deploy is `processedWithSuccess`. The key is never read, printed or copied to the
host.

`make unit-all` returns `not_run` (exit 2) unless a healthy devnet is reachable and
`RHOBUILDER_DEVNET=1` is set:

```sh
RHOBUILDER_DEVNET=1 make unit-all
```

Environment: `RHOBUILDER_NODE` (default `http://localhost:40403`),
`RHOBUILDER_CONTAINER` (default `devnet-bootstrap`), `RHOBUILDER_SHARD` (default `/root`),
`RHOBUILDER_KEY_PATH` (default `/var/lib/rnode/validator.hex`).

This is a deployment smoke, not a behavioural suite. `deployments/suite-results.json`
records `pass`/`fail`/`not_run`, and a suite that cannot reach a healthy node is never a
pass.

## Signed-write acceptance

The smoke is not enough for a signed app. Add suites for:

- refused before signing: wrong or unknown genesis, zero POSTs;
- accepted -> included -> finalized; the execution result read at the same inclusion block;
- timeout, 503 or ambiguous reply; the receipt survives and the same deploy id resumes after
  a reload;
- a finalized error is terminal and charged;
- exactly one install POST.

A suite that passed only on retry is `flaky`; keep the first trace and fail. Do not widen
timeouts to hide it.

## Release preflight

Pin before any deploy: frontend source SHA + served `index.html` SHA-256 + `version.json`;
node source SHA + binary SHA-256; networkId, shardId and block-zero genesis. A runner
without a required pin exits nonzero and writes nothing. Record the result under
`deployments/`; local evidence is not public-testnet authorization.
