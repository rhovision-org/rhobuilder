# Contributing

Work on `main`; do not branch or push without the maintainer asking.

## Scope

A change to the core builder needs a **bounded outcome**, a **named owner**, one
**independently deliverable first slice**, **acceptance evidence**, and an explicit
**out-of-scope** statement. If the work is a programme — multiple milestones, new
surfaces, new crates or a research question — scope the first slice here or move it to
its own repository that consumes rhobuilder's stable seams.

A high-priority epic without a plan is not accepted. The issue tracker is not a wishlist;
an open epic with no owner, slice or boundary displaces the work that ships. See
[Stages and risk gates](docs/src/stages.md) and the [roadmap](docs/src/roadmap.md).

## Before a change

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
node --test agents/deepseek/plugin/test/*.test.mjs
node --test mcp/test/*.test.mjs
python3 -m unittest discover -s tools/tests -v
python3 tools/vendor_install.py --check
python3 tools/check_doc_claims.py
make check
make public-host-test
```

When changing `deploy/public-hosting`, the public launcher, the studio environment/hosted
paths or release packaging, also run `make public-host-artifacts-check` (with
`shellcheck`, `nginx`, `systemd-analyze` and `visudo`) and, with a built CLI and DSH,
`make public-host-smoke`.

## Invariants

- The Rust CLI is the decision boundary. The DSH plugin and MCP server only validate and
  forward; they never scrape human output or sign.
- Vendored sibling terms are pinned by commit and hash. Change a plan only with a new pin
  and a regenerated `ORIGIN.json`.
- Do not modify a sibling repository. Read pinned blobs with `git show`.
- Keep `owed` first-class. Never describe a shallow Lean model as a Rholang refinement.
- No secret in a fixture, log, JSON envelope, commit or test output.
- Live testnet actions are gated. A test that would sign against testnet must use a mock
  transport or an explicit `not_run`.

## Commit identity

Use `patrickmockridge <patrickmockridge@gmail.com>`.
