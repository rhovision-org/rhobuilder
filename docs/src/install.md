# Install

`rhobuilder` runs as a Rust CLI, a DeepSeek Harness (DSH) web/headless profile, and a
read-only MCP server. You can use the complete release tarball or work from a source
checkout.

## Prerequisites

| Need | Version / notes |
|---|---|
| Node | 24.9.0+ for DSH 0.2.2-rc.5 (the package declares `engines.node >=24.9.0`). DSH 0.2.3-alpha.2 declares `^24.22.3 || >=26.13.1`. Older Node may start DSH but is unsupported. |
| Rust | 1.95.0; the repository pins it in `rust-toolchain.toml`. |
| Python | 3.11+ for the launcher (`tomllib`), devnet tool, checkers and release packager. |
| Docker | Used by Rholo SysDev and End-to-end; missing is a warning, not a mode lock. |
| Lean / `lake` | Used by Rholo SysDev and End-to-end; a missing tool is a warning and its checks report `not_run`. |
| mdBook | Only to rebuild this book; release tarballs ship `docs/book` at `/docs`. |
| git + network | The first source build fetches the pinned `rcash-sdk` git dependency. |

The modes and their exact prerequisites are in [Modes](modes.md). Vibe is the minimum
path: Node, Python, the rhobuilder CLI and DSH. SysDev and End-to-end use Lean 4.12 + lake,
Docker and a healthy devnet when available; without them the modes stay selectable and the
dependent checks report `not_run`.

## Check first

```sh
./launch-local.sh --check --json
```

Read `setupRequired`, `degraded`, `modeWarnings` and each `hint`. A `setup` item is not a
pass. The default mode is End-to-end; missing Lean/Docker/devnet is a warning, so the mode
stays selectable, `--check` exits 0 and dependent checks report `not_run`. Only a broken
core runtime (Node, DSH, rhobuilder, plugin, UI, skills, registry, templates, Python)
leaves `setupRequired` and exits 2. A Node below the DSH package's `engines.node` floor is
reported as `node: setup`; the launcher warns but may still start an older Node, which is
unsupported. `--check` is read-only; it does not start the devnet or change the workspace.

Typical results:

- `ok` — Node at or above the DSH engine floor, DSH, CLI, plugin, UI, Python, registry and
  templates.
- `warn` — npx/network fetch, source-build fallback, missing mdBook, unset `RHOLO_DIR`.
- `setup` — a broken core runtime, Node below the DSH `engines.node` floor, or an API key
  for a headless run. Missing Docker/devnet or Lean/lake is a mode warning, not `setup`;
  unexported skills remain `setup` because the launcher writes them.

See [Troubleshooting](troubleshooting.md) for each setup item.

```sh
./launch-local.sh --check --work-mode vibe
./launch-local.sh --check --work-mode sysdev
./launch-local.sh --check --work-mode end-to-end
```

The studio builds this book at launch when mdBook is available and serves it at `/docs`.
A release tarball ships the built book, so `/docs` works without mdBook.

## Source checkout

```sh
git clone https://github.com/rhovision-org/rhobuilder
cd rhobuilder
cargo build -p rhobuilder-cli
./target/debug/rhobuilder version --json
./launch-local.sh --check --json
```

A source build is the fastest way to work on the builder itself. The CLI defaults to
`registry/` and `templates/dapp/` in the current checkout. Start the studio with
`./launch-local.sh` and no mode argument; the first start asks for a provider and
API key if none is configured.

## Complete release tarball

Build and self-test the package:

```sh
cargo build --release -p rhobuilder-cli
python3 tools/package_release.py --check --build --self-test --json
```

The artifact is `dist/rhobuilder-<version>-linux-<arch>.tar.gz` plus a `.sha256` file. It
contains the binary, `launch-local.sh`, `deploy-public.sh`, the
`deploy/public-hosting` control plane/helper/units/examples, registry, templates, formal
library, DSH plugin/UI, skills, tools, MCP server, gates, fixtures and docs. The package
self-test checks the public deployment entry points and runs the offline public-hosting
suite.

```sh
cd dist
sha256sum -c rhobuilder-0.1.0-linux-x86_64.tar.gz.sha256
tar xzf rhobuilder-0.1.0-linux-x86_64.tar.gz
cd rhobuilder-0.1.0-linux-x86_64
./bin/rhobuilder version --json
./launch-local.sh --check --json
./deploy-public.sh --help
```

`./launch-local.sh` is the one local studio command for a package or source checkout. It
sets `RHOBUILDER_REGISTRY` and `RHOBUILDER_TEMPLATES` to the package contents when packaged,
and forwards flags to `tools/launch_dsh.py`. The old packaged `launch-rhobuilder.sh` name
is a compatibility alias. Run it with no arguments to open the
studio locally. Public servers do not use this launcher: deploy with `sudo
./deploy-public.sh` from `/opt/rhobuilder` as described in [Public multi-user
hosting](public-hosting.md).

## Environment variables

| Variable | Purpose |
|---|---|
| `RHOBUILDER_REGISTRY` | Registry root; default `registry/` or the package registry. |
| `RHOBUILDER_TEMPLATES` | Scaffold template root; default `templates/dapp/`. |
| `RHOBUILDER_BIN` | CLI path used by `tools/devnet.py`. |
| `RHOBUILDER_WORKSPACE` | Root for composer saves and `designs/`; default installation root. |
| `RHOBUILDER_NODE` | Devnet endpoint; default `http://localhost:40403`. |
| `RHOBUILDER_CONTAINER` | Devnet container; default `devnet-bootstrap`. |
| `RHOBUILDER_DEVNET` | Set to `1` for generated-project devnet suites. |
| `DSH_HOME` | DSH home for credentials, sessions, skills and the workspace pin. The launcher uses `--dsh-home`, else `DSH_HOME`, else `~/.dsh`. |
| `RHOBUILDER_WALLET` | Optional deploy wallet path; default `<workspace>/.ops/wallet/wallet.json`. |
| `DEEPSEEK_API_KEY` | DeepSeek chat credential; the studio can also store it through the setup dialog. |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `MOONSHOT_API_KEY`, `MINIMAX_API_KEY` | Optional provider credentials; preloaded endpoints are in `harness.toml`. |
| `RHOBUILDER_DSH_API_KEY` | Credential ref for a custom gateway. |

A hosted launch (`--hosted`) removes every declared provider key ref from the child
environment; that instance reads keys only from its own `--dsh-home`. See
[Hosting on a server](hosting.md).

## Upgrade and uninstall

- Tarball: extract the new version into a new directory and point your shell wrapper at it.
  Keep `.ops/` and any project directories; they are not part of the package. Provider
  keys, sessions and the workspace pin live in `~/.dsh` (unless you set `--dsh-home` or
  `DSH_HOME`), so they survive extraction.
- Upgrading from an older release that used the checkout-local `.dsh-home`: the launcher
  names the legacy path when it holds the selected provider key. Re-enter the key once in
  **Studio → Providers** to move it to `~/.dsh`, or launch with
  `--dsh-home <old-checkout>/.dsh-home` to keep using the old store.
- Source: `git pull`, rebuild, and rerun `python3 tools/package_release.py --check`.
- The launcher and CLI do not write outside the checkout/package except for the DSH home
  (`~/.dsh` by default), the workspace designs, `.dsh/`, `.ops/` and the directories you
  explicitly pass to scaffold/deploy.

## Next

- [Quickstart](start.md) — first design, validation and scaffold plan.
- [DeepSeek Harness](dsh.md) — launcher, plugin and presets.
- [Command reference](command-reference.md) — every command and flag.
