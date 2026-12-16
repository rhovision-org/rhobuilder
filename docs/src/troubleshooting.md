# Troubleshooting

Start with the read-only checks:

```sh
./launch-local.sh --check --json
python3 tools/devnet.py status --json
./target/debug/rhobuilder --json project status --project <dir>
```

`setup` means a prerequisite is missing, not that the command passed. `not_run` means the
check did not execute.

## Readiness and environment

| Symptom | Cause | Fix |
|---|---|---|
| `warn` for `api-key` | No provider key is exported or stored. A web launch still starts so the setup dialog can collect one. | Choose a provider in the setup dialog or **Studio → Providers**, or export the provider's key. Read-only checks still work. |
| `setupRequired` contains `api-key` | A headless run has no key for the selected provider. | Export the provider key or pass `--api-key-env`; headless cannot open the setup dialog. |
| `warn` for `providers` | The provider table is declared but no key is configured yet. | Connect a provider in the studio; the endpoints are preloaded. |
| A key that worked before now shows **No key** | The launch is using a different DSH home, often an ambient `DSH_HOME` or a legacy checkout-local `.dsh-home`. | Read `dshHome`/`credentialStore`/`legacyKeyHome` in `--check --json`; re-enter the key in **Studio → Providers**, or relaunch with `--dsh-home <old-home>`. Precedence is `--dsh-home` > `DSH_HOME` > `~/.dsh`. |
| `warnings` names `devnet` | The container or node is stopped, unhealthy or has an empty `/genesis` mount. | `python3 tools/devnet.py status --json`; then `start`/`wait`, or `up --execute --consent local-devnet` for a broken container. The mode stays selectable. |
| `warnings` names `lake`/`lean` | Lean is not installed (or is below 4.12). | Install Lean 4.12 + lake with elan; SysDev/End-to-end remain selectable and formal checks report `not_run`. |
| `warnings` names `docker` | Docker is missing or its daemon is stopped. | Install Docker Engine, start the daemon, and confirm `docker info` succeeds. SysDev/End-to-end remain selectable; devnet checks stay `not_run`. |
| `warn` for `mdbook` | Docs cannot build. | Install mdBook; it is not needed for the studio or CLI. |
| `npx` warning | DSH will be fetched on first launch. | Needs network; install DSH locally to avoid the fetch. |
| Node/DSH engine mismatch | DSH 0.2.2-rc.5 declares Node `>=24.9.0`; DSH 0.2.3-alpha.2 declares `^24.22.3` or `>=26.13.1`. Older guides said Node 22 for 0.2.2-rc.5, which is wrong. | Install Node 24.9+ (for 0.2.2-rc.5) or the 0.2.3 range. The launcher and `--check` report the engine floor; older Node may start DSH but is unsupported. |
| Deploy wallet shows **Locked** after a restart | The password is held only in the studio host process memory. A configured wallet is not a setup failure. | Chat still works. Use **Unlock wallet** in Readiness or **Studio → Deploy wallet** when you need to plan or sign a deploy. |

## Devnet

| Symptom | Cause | Fix |
|---|---|---|
| Node unreachable | Container stopped or endpoint wrong. | `devnet.py start`, or set `RHOBUILDER_NODE` to the remote node. |
| `degraded: critical` | Resource latch/throttle. | `devnet.py wait`; the tool never restarts automatically. Recover the container deliberately. |
| Container missing or `up` needed | It was never created, or its `/genesis` bind mount is empty (for example a deleted `/tmp` source). | `python3 tools/devnet.py up --execute --consent local-devnet` recreates it from an RNodeRust checkout, keeps volumes, and never deploys or signs. |
| `onboard --execute` refuses | Container missing or node not healthy. | Fix the node; onboarding is devnet-only and stops on the first failure. |
| `devnet up`/`onboard` say **dry run; nothing executed** | `--execute` is absent; the command only planned. | Re-run with `--execute --consent local-devnet`. |
| `devnet status` says the daemon is down | Docker is installed but its daemon is stopped. | Start the daemon (`sudo systemctl start docker`) and retry; do not recreate the devnet. |
| `devnet status` exits 4 | The node is unavailable or unhealthy. | `devnet wait`, or start the container/daemon; exit 4 is node-unavailable, not a usage error. |
| HTTP 429 from testnet | Public read budget. | Wait/retry; a 429 is `not_run`, never a pass. |

## Design, scaffold and tests

| Symptom | Cause | Fix |
|---|---|---|
| `design check` refuses | Duplicate commodity, missing alternatives, bad acceptance, invalid override. | Read `reuse.conflicts`/`validation.checks`; reuse the primitive or record an approved override. |
| Scaffold refused | The design gate did not pass. | Read the printed design/reuse checks and conflicts; `--apply` never bypasses the gate. |
| `deploy plan` exits 3 / `MissingDependency` | The app reuses shared primitives that are not registered for that network. | Install or verify the pinned roots, or fix the reuse entry; the plan is not executable until the dependency resolves. |
| `registry drift` exits 3 with `0 checked` or `skipped` | Pins are TBD, or the sibling checkouts are absent, so nothing was verified. | Resolve the maintainer pins or run from a checkout that contains the pinned repositories. |
| `project status` shows `Owed` | Mutating arms lack a Lean obligation. | Add the model/theorem or keep `owed` honestly. |
| `project status` shows `Not run` | No recorded suite, no lake, or devnet off. | Run the relevant gate/suite; do not treat it as pass. |
| Generated suite says `not_run` | Devnet unreachable or `RHOBUILDER_DEVNET` unset. | Start the devnet and export `RHOBUILDER_DEVNET=1`; check `run_suites.py` first. |
| `formal check` fails on generated scaffold | Generic arms are `owed` and `--strict` rejects that. | Expected by design; the `bookable-service` example is the reference strict pass. |

## Modes, demo code and docs

| Symptom | Cause | Fix |
|---|---|---|
| **Rholo SysDev has warnings** | Lean/lake, Docker or the devnet is missing. SysDev is still selectable; its dependent checks stay `not_run`. | Read `modes.sysdev.warnings` or the mode card. Install Lean/lake with elan, start Docker, then `python3 tools/devnet.py up --execute --consent local-devnet` if the container is broken. Re-check. |
| **End-to-end or SysDev started with warnings** | A runtime tool or the devnet is missing. The mode starts; devnet/formal checks stay `not_run`. | Install the tool or run `python3 tools/devnet.py up --execute --consent local-devnet`; Re-check. Nothing is downgraded to Vibe. |
| Remembered mode shows warnings | The prerequisites for the remembered mode disappeared. | The mode stays selected; fix the named tool and Re-check. |
| `demo-check` fails | A code file in a demo project is missing the `DEMO CODE` banner. | Add the banner to every code file, or remove `"demo": true` only after SysDev/End-to-end verification. |
| `deploy plan` exits 5 with `DemoProject` | The project is still marked demo. | Complete SysDev/End-to-end verification, remove `"demo": true` (and the banner), then plan again. |
| `/docs` shows “The manual is not built” | `docs/book/index.html` is missing and mdBook was unavailable at launch. | Run `make docs` (requires mdBook) or use a release tarball, which ships the built book. |
| `/docs` asks you to reopen from the studio | The docs route is behind the studio browser token. | Use the **Docs** button or the launch URL; the page is not public. |
| Hosted launch exits 2 | `--hosted` was used without explicit `--dsh-home`/`--workspace`, a path is owned by another user, or a wildcard `--host` was requested. | Pass the user's own home and workspace, bind `127.0.0.1`, and let the TLS proxy listen publicly. See [Hosting on a server](hosting.md). |
| Hosted instance says no key although a server key is exported | Hosted mode strips declared provider key refs from the child environment. | Enter the key in that user's setup dialog; it is held only in their studio process memory and requires re-entry after a restart. |
| Proxy returns 403/401 after login | The proxy rewrote `Host`/`Origin`, or the authority is missing from `--trusted-host`. | Preserve the browser-visible `Host` and pass the same authority as `--trusted-host`. |

## Studio session and connection

| Symptom | Cause | Fix |
|---|---|---|
| `client api: session/prompt failed: NetworkError … (gateway/internal)` | The tab was asleep and its connection died; DSH reports the failed transport before rhobuilder can replace it. The prompt did not run. | Reload and resend. This is not a sign-out and nothing saved is lost; the studio blocks new sends while it reconnects. |
| **Reconnecting** or **Can't reach the studio** | The tab woke, the network dropped, or the studio process stopped. | Wait for the reconnect; use **Try again** or **Reload** in the banner. Your chats and designs are saved. |
| **Sign in required** page instead of the studio | The browser has no valid studio session cookie: the bare address was opened, cookies were cleared, a different browser profile or hostname is in use, or the studio restarted and rotated its link. | Follow the page: open the current launcher URL including `?token=…` on the same host and port (for example `127.0.0.1`, not `localhost`); in public mode use **Sign in**; an open studio tab can use **Sign in again** with the link. Nothing was lost. |
| **Signed out** dialog | The browser's studio cookie expired or was cleared, or you clicked **Sign out of this browser**. | Click **Sign in again**: a hosted studio opens the account page; a local studio asks for the link the launcher printed. **Stay signed out** leaves a banner; reloading `/` without a cookie shows DSH's own 401 page. |
| Still signed in after restarting the studio | DSH browser cookies are signed with a stored secret and last up to 30 days; a restart rotates the sign-in link, not the browsers. | Use **Sign out of this browser**, or clear the browser cookie. Other browsers are unaffected. |
| Sign out left another browser signed in | Sign out clears the requesting browser only. | Sign out in that browser too, or clear its cookie. |

## Public hosting (OAuth)

| Symptom | Cause | Fix |
|---|---|---|
| Redirect loop between `/` and `/login` | The control plane cannot set a Secure cookie (plain HTTP behind the proxy) or the public URL/Host does not match the browser. | Serve HTTPS at the configured `publicUrl`; preserve `Host` in the proxy and pass the same authority as `--trusted-host`. |
| "This account cannot be linked automatically" | The verified email is already bound to a different provider subject. | Sign in with the original GitHub/Google account for that email, or resolve the conflict in the account database with an operator. |
| `400 unexpected Host header` | The proxy rewrote `Host` or the public URL has a different authority. | Send the browser-visible Host; do not add `X-Forwarded-Host`; match `publicUrl`. |
| Studio returns 502/503 after login | The account's instance did not start or all active instances have live connections. | Check `systemctl status 'rhobuilder-public-instance@<account>'` and its journal; `maxActive` busy is a retry-later condition. |
| An instance restarts after a control-plane restart | Durable sessions remain, but startup stops leftover units and cached DSH cookies so a stale unlock is not kept alive. | No action: the next authenticated request starts a fresh isolated instance and re-exchanges its launch URL. |
| User's provider key works only for them | Provider keys live only in each user's private `DSH_HOME`; there is no server-wide key. | That is the isolation boundary; each user enters their own key in Studio → Providers. |
| `--environment public` refuses to start | Public mode only runs inside the control plane, which sets `RHOBUILDER_PUBLIC_INSTANCE=1`. | Public instances are started by the `rhobuilder-public` control plane deployed with `sudo ./deploy-public.sh`; use `./launch-local.sh` for local or the hosted launcher for `private-hosted`. |

## Keys and live gates

| Symptom | Cause | Fix |
|---|---|---|
| Exit 6 / `unsafe_key` | Key path outside the allowed location, wrong mode, or a devnet key used live. | Use a mode-0600 key under the project/installation; never paste a key into chat. |
| `WrongPassword` | The wallet password does not decrypt the local keystore. | Re-enter it in the startup dialog or **Studio → Deploy wallet**; it is never stored. |
| `NoFaucet` / `NoEndpoint` | The network has no public faucet or no live endpoint (mainnet today). | Fund the address by transfer, or wait for a live profile. |
| `WalletExists` | Creating/importing would replace an existing wallet. | Reuse the existing wallet or pass `--force` from the CLI after backing it up. |
| Wallet says no key after import | The encrypted wallet is present but locked. | Unlock with the wallet password; the address alone is public. |
| Exit 5 on `--execute` | Missing `--allow-live`, funded key, confirmation token or approved campaign. | Run the dry-run, get approval, commit the campaign for this identity/window, then pass the exact token. |
| `SigningIdentity` / `IdentityMismatch` | The profile has no usable genesis/shard pin, or the node reports a different network/shard/genesis. | Fix the profile identity or re-probe; no signed bytes are sent. |
| `OpCacheSchemeMismatch` | A cached signed body came from another scheme or genesis. | Use a fresh `--op-cache`; do not replay the old entry. |
| `LegacySigningRefused` | `--legacy-signing` was used on testnet/mainnet. | It is devnet-only; live networks sign the D-1 preimage. |
| `RootConflict` | The client release and install manifest name different roots. | Stop and reconcile; do not pick one silently. |
| `PreviousGenesis` | A root or manifest is bound to an earlier genesis. | Re-verify it against the current genesis. |
| `CampaignMissing` / `CampaignExpired` / `CampaignScope` | No approved campaign, the window closed, or the app is out of scope. | Commit an approved campaign for the exact identity and current window. |
| Testnet preflight has blockers | Unverified roots, TBD pins, pending HTTP admission or a missing campaign. | Keep the path read-only until rholo#729, verified roots and an approved campaign are recorded. |
| Mainnet refused | No live rhovision mainnet. | Run `registry activation --network mainnet` to see the unmet prerequisites. |

## Docs and UI

| Symptom | Cause | Fix |
|---|---|---|
| `docs-check` reports unlisted page | New `.md` not in `SUMMARY.md`. | Add it under the right part. |
| `docs-check` reports broken link/anchor | Renamed heading or path. | Fix the link; anchors use heading slugs. |
| `docs-check` reports duplicate status | A second `Area | Status` table. | Keep the table only in `docs/src/index.md`. |
| HMR `EMFILE: too many open files` | Host inotify instance limit. | The web server can still serve; increase the host limit or disable/reduce watchers. |
| Studio shows `Not checked` | The CLI/design gate could not run. | Check readiness and the CLI path; this is not a design refusal. |
| Composer is blocked | No model route is configured or selected. | Connect a provider; the studio selects its default model automatically. |
| **Connect** only flashes and the dialog stays | The old gate treated a configured-but-locked wallet as missing setup. It no longer does. | Update to the current build. If it persists, read the dialog's notice and **Retry**; `--check --json` names a missing key or an unreachable model catalog. |
| **Copy** says **Copy failed** | The browser denied the Clipboard API (insecure context, cross-origin iframe, or no focus). | Select the visible text and copy it manually; the button never silently no-ops. |
| `This turn failed / Request quota exhausted` | The provider account behind the API key has no quota or credit. This is not a rhobuilder limit. | Top up with the provider (the notice links billing/usage), or connect a different key in **Studio → Providers**. DSH account credits are a separate, disabled account route. |
| **More**/`Feedback`/`Open configuration file` seem to belong to rhobuilder | They are stock DeepSeek Harness chrome. `Open configuration file` edits DSH's settings document, not the provider key. | Use **Studio → Providers** for the key; rhobuilder docs and issues are linked from **Settings → Rhobuilder settings**. |
| Composer save 409 | `design.json` already exists. | Confirm overwrite explicitly. |
| Composer save 400 | Absolute/`..`/symlink path, or missing `.rhobuilder.json`. | Use `designs/<slug>.json` or an existing project under the workspace. |
| A skill toggle did not take effect | Skills apply from the next turn, and only to a session created from the Studio. | Send the next turn, or start a Studio session; an old session keeps its preset. |
| Changing the agent family is refused | DSH locks a preset after the first turn. | Use **Rebranch**; the studio starts a new session with a continuity brief. |
| Studio says the skill catalog is shared | The runtime could not register a token-scoped preset. | Expected fallback: concurrent sessions in the same family share the active set. |
| `wallet command did not return JSON` | The studio host called a stale `rhobuilder` binary that lacks the wallet subcommands. | Rebuild with `cargo build --release -p rhobuilder-cli`, or launch with `--rhobuilder target/debug/rhobuilder`. `./launch-local.sh --check --json` warns when the release binary is stale and names the missing features. |
| Keystore backup says "download requested", not "saved" | The browser used the anchor fallback, which cannot confirm a blocked download. | Use **Download encrypted keystore** and confirm the file appears. Browsers with the File System Access API use a save dialog and report a verified save. |

## Docs and release

| Symptom | Cause | Fix |
|---|---|---|
| Package check rejects machine-local paths | `/home/<user>` leaked into a text file. | Use `$HOME`, `--source-root` or relative paths. |
| Package self-test fails | Missing tool/registry/template, or launcher overlay invalid. | Run the failing command from the extracted tarball; check `tools/package_release.py`. |
| `mdbook build` fails | New page not in SUMMARY or invalid markdown. | Fix `SUMMARY.md`/the page, then rerun `make docs-check`. |

See [Command reference](command-reference.md) for flags and [Security model](security.md)
for the boundaries behind these failures.
