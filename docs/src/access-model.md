# Access model

> Generated from `access/intent.json` by `tools/check_access_intent.py`. Edit the
> intent, then run `make access-render`. Hand edits to this page fail the checker.

Two independent capability paths (AI model provider and deploy wallet) over a gated network matrix. A provider route unlocks chat and planning; an unlocked deploy wallet unlocks balance, faucet and deploy. Neither path is a prerequisite of the other. The read-only injected wallet can read and request the faucet but can never sign or deploy.

## Full access

- Full access means: `cap.provider:routable`, `cap.wallet.deploy:deployable`.
- A deploy requires: `cap.wallet.deploy:unlocked`, `network:deploy-gate`.
- Never: `cap.wallet.injected:sign`, `cap.wallet.injected:deploy`, `network:mainnet-deploy`, `agent:sign`, `agent:fund`, `agent:deploy`.
- Independence: A missing, locked or failed wallet MUST NOT block chat. A missing or failed provider MUST NOT hide the wallet section. Skipping either path MUST leave the other visible.

## Capabilities

| Capability | Kind | Owner | States | Provides |
|---|---|---|---|---|
| `cap.provider` | secret | studio | absent, keyed, saved, declared, routable | chat, plan |
| `cap.wallet.deploy` | secret | local-cli | absent, created, imported, backed-up, unlocked, funded, deployable | balance, faucet, deploy |
| `cap.wallet.injected` | read-only | browser-extension | disconnected, connected | address, balance, faucet |
| `cap.public.admin` | authority | public.host | unconfigured, configured | moderation, runtime-settings |

## Networks

| Network | Read | Faucet | Deploy | Refused before HTTP | Requires |
|---|---|---|---|---|---|
| devnet | allowed | local-validator | allowed | no | local-devnet |
| testnet | allowed-without-key | address-only | gated | no | funded-key, stage, campaign, allow-live, confirm-token |
| mainnet | profile-only | none | refused | yes |  |

## Counts

- The access intent binds `72` transitions, `11` invariants, `22` actions and `92` tests.

## Actions

| Id | Surface | Items | Requires | Acceptance |
|---|---|---|---|---|
| A-STUDIO-HOST-READ | studio.host | `/wallet`, `/wallet/balance`, `/network` | network:read | AC48 |
| A-STUDIO-HOST-READONLY-WALLET | studio.host | `/wallet/connect`, `/wallet/fund-address` | cap.wallet.injected:connected | AC60 |
| A-STUDIO-HOST-WALLET-LIFECYCLE | studio.host | `/wallet/create`, `/wallet/import`, `/wallet/import-incoming`, `/wallet/unlock`, `/wallet/lock`, `/wallet/export-keystore` | cap.wallet.deploy | AC46 |
| A-STUDIO-HOST-FUND | studio.host | `/wallet/fund` | cap.wallet.deploy:unlocked, network:faucet | AC48 |
| A-STUDIO-HOST-DEPLOY | studio.host | `/wallet/deploy-plan`, `/wallet/deploy` | cap.wallet.deploy:unlocked, network:deploy-gate | AC49 |
| A-STUDIO-CLIENT-READ | studio.client | `/wallet`, `/wallet/balance` | network:read | AC48 |
| A-STUDIO-CLIENT-READONLY-WALLET | studio.client | `/wallet/connect`, `/wallet/fund-address` | cap.wallet.injected:connected | AC60 |
| A-STUDIO-CLIENT-WALLET-LIFECYCLE | studio.client | `/wallet/create`, `/wallet/import`, `/wallet/import-incoming`, `/wallet/unlock`, `/wallet/lock`, `/wallet/export-keystore` | cap.wallet.deploy | AC46 |
| A-STUDIO-CLIENT-FUND | studio.client | `/wallet/fund` | cap.wallet.deploy:unlocked, network:faucet | AC48 |
| A-STUDIO-CLIENT-DEPLOY | studio.client | `/wallet/deploy-plan`, `/wallet/deploy` | cap.wallet.deploy:unlocked, network:deploy-gate | AC49 |
| A-PLUGIN-READ-ONLY | plugin | `rhobuilder_registry`, `rhobuilder_design`, `rhobuilder_scaffold`, `rhobuilder_check`, `rhobuilder_status`, `rhobuilder_review`, `rhobuilder_plan`, `rhobuilder_chain` | cap.provider:routable | AC64 |
| A-MCP-READ-ONLY | mcp | `rhobuilder_registry_list`, `rhobuilder_registry_get`, `rhobuilder_registry_graph`, `rhobuilder_registry_drift`, `rhobuilder_design_check`, `rhobuilder_scaffold_plan`, `rhobuilder_chain_probe`, `rhobuilder_deploy_plan`, `rhobuilder_baseline_plan`, `rhobuilder_baseline_verify`, `rhobuilder_check`, `rhobuilder_formal_check`, `rhobuilder_review_show`, `rhobuilder_review_verify` | cap.provider:routable | AC64 |
| A-CLI-WALLET | cli | `wallet create`, `wallet import`, `wallet status`, `wallet unlock`, `wallet balance`, `wallet fund`, `wallet address`, `wallet export-keystore` | cap.wallet.deploy | AC50 |
| A-CLI-DEPLOY | cli | `deploy plan`, `deploy execute`, `baseline fund` | cap.wallet.deploy:unlocked, network:deploy-gate | AC49 |
| A-TEMPLATE-READ | template | `readBalance`, `revAddressOfEthAddress`, `isRevAddress`, `balanceTerm`, `requestAccounts`, `watchInjectedProvider` | network:read | AC60 |
| A-TEMPLATE-FAUCET | template | `requestFaucet`, `runFaucetFlow`, `faucetCopy` | network:faucet | AC61 |
| A-TEMPLATE-SUPPORT | template | `pickInjectedProvider`, `providerCandidates`, `providerKind`, `providerLabel`, `base58`, `unbase58`, `unhex`, `normalizeEthAddress`, `isEthAddress`, `NETWORKS`, `DEFAULT_NETWORK`, `MAINNET_DISABLED_REASON` |  | AC60 |
| A-PUBLIC-HOST-AUTH | public.host | `/login`, `/oauth/<provider>/start`, `/oauth/<provider>/callback`, `/starting`, `/starting/retry`, `/rhobuilder/api/instance/status`, `/logout`, `/rhobuilder/api/session/sign-out`, `/healthz` | cap.provider:routable | AC66 |
| A-PUBLIC-HOST-ADMIN | public.host | `/admin`, `/rhobuilder/api/admin/accounts`, `/rhobuilder/api/admin/accounts/disable`, `/rhobuilder/api/admin/accounts/enable`, `/rhobuilder/api/admin/accounts/remove`, `/rhobuilder/api/admin/settings`, `/admin/new-feedback`, `/rhobuilder/api/admin/feedback`, `/rhobuilder/api/admin/feedback/read`, `/rhobuilder/api/admin/feedback/remove` | cap.public.admin:configured | AC68 |
| A-PUBLIC-HOST-FEEDBACK | public.host | `/feedback-api/challenge`, `/feedback-api/send` |  | AC69 |
| A-STUDIO-HOST-SURFACES | studio.host | `/`, `/design-load`, `/design-save`, `/design-validate`, `/docs`, `/evidence`, `/examples`, `/health`, `/index.html`, `/preflight`, `/project-status`, `/readiness`, `/registry`, `/rhobuilder-ui/rhobuilder-favicon.svg`, `/rhobuilder-ui/rhobuilder-mark.svg`, `/rhobuilder-ui/rhobuilder-wordmark.svg`, `/rhobuilder/signed-out`, `/scaffold-plan`, `/session/sign-out`, `/studio/bind`, `/studio/catalog`, `/studio/credentials/lock`, `/studio/devnet`, `/studio/preset`, `/studio/providers`, `/studio/skills`, `/studio/status`, `/summary` |  | AC62 |
| A-CLI-COMMANDS | cli | `baseline keygen`, `baseline plan`, `baseline preflight`, `baseline run`, `baseline verify`, `chain call`, `chain deploy-status`, `chain probe`, `chain status`, `check`, `design check`, `design report`, `design validate`, `formal check`, `formal sync`, `new`, `project status`, `provenance record`, `provenance verify`, `registry activation`, `registry drift`, `registry get`, `registry graph`, `registry list`, `registry verify`, `review record`, `review show`, `review verify`, `stage check`, `trace`, `version` |  | AC62 |

## Transitions

| Id | Surface | From → To | Claim | Test |
|---|---|---|---|---|
| T-PROV-1 | studio.client | provider:keyed → provider:declared | Saving a provider stores the endpoint and credential and closes setup only when both paths are ready. | `agents/deepseek/ui/test/access-provider.test.mjs` — setup gate saves a provider key and closes when both paths are ready |
| T-PROV-2 | studio.client | provider:absent → provider:keyed | Key characters, endpoint and custom model are validated before any mutation. | `agents/deepseek/ui/test/access-provider.test.mjs` — setup gate validates key characters and endpoint before mutating settings |
| T-PROV-3 | studio.client | provider:declared → provider:routable | A saved provider with a model catalog clears the composer block. | `agents/deepseek/ui/test/access-provider.test.mjs` — a saved provider with a model catalog unblocks the composer |
| T-PROV-4 | studio.client | provider:absent → provider:skipped | Provider skip leaves the wallet path visible and readiness keeps warning about the provider. | `agents/deepseek/ui/test/access-provider.test.mjs` — provider skip keeps the wallet path visible and readiness warning |
| T-PROV-5 | studio.client | provider:declared → provider:failed | A provider-declarations failure renders its own error and Retry and still renders the wallet card. | `agents/deepseek/ui/test/access-provider.test.mjs` — provider declarations failure renders retry and the wallet card |
| T-PROV-6 | studio.client | provider:failed → provider:declared | Retry re-probes the catalog and clears the declarations error. | `agents/deepseek/ui/test/access-provider.test.mjs` — provider retry re-probes and clears the error |
| T-PROV-7 | studio.client | provider:saved → composer:blocked | A model-catalog failure keeps the composer blocked with the catalog reason. | `agents/deepseek/ui/test/access-provider.test.mjs` — model catalog failure keeps the composer blocked with the catalog reason |
| T-WAL-1 | studio.client | wallet:absent → wallet:funded | Create test wallet creates, exports and verifies the backup before it requests test REV. | `agents/deepseek/ui/test/access-wallet.test.mjs` — create test wallet backs up before requesting test REV |
| T-WAL-2 | studio.client | wallet:absent → wallet:absent | Create refuses short or mismatched passwords without a create POST. | `agents/deepseek/ui/test/access-wallet.test.mjs` — create test wallet refuses short or mismatched passwords without a POST |
| T-WAL-3 | studio.client | wallet:created → wallet:backup-failed | A failed keystore export skips the faucet and keeps the download action. | `agents/deepseek/ui/test/access-wallet.test.mjs` — a failed keystore export skips the faucet and keeps the download action |
| T-WAL-4 | studio.client | wallet:created → wallet:backup-unverified | A cancelled keystore save skips the faucet; an unverified anchor download is reported as requested, not saved. | `agents/deepseek/ui/test/access-wallet.test.mjs` — a cancelled keystore save skips the faucet and an anchor download is reported as requested |
| T-WAL-5 | studio.client | wallet:waiting → wallet:funded | Only an observed balance above the starting balance funds the wallet; a deploy id alone is not proof. | `agents/deepseek/ui/test/access-wallet.test.mjs` — a deploy id alone does not fund; only a higher balance does |
| T-WAL-6 | studio.client | wallet:requesting → wallet:rate-limited | A faucet rate limit maps retryAfter and offers Retry. | `agents/deepseek/ui/test/access-wallet.test.mjs` — faucet rate limit maps retryAfter and offers retry |
| T-WAL-7 | studio.client | wallet:requesting → wallet:refused | A faucet refusal surfaces the node message. | `agents/deepseek/ui/test/access-wallet.test.mjs` — faucet refusal surfaces the node message |
| T-WAL-8 | studio.client | wallet:waiting → wallet:cancelled | Cancel aborts the faucet and a late completion cannot overwrite the cancelled state. | `agents/deepseek/ui/test/access-wallet.test.mjs` — cancel aborts the faucet and a late state cannot overwrite it |
| T-WAL-9 | studio.client | wallet:idle → wallet:requesting | A double click sends exactly one fund request. | `agents/deepseek/ui/test/access-wallet.test.mjs` — a double click sends exactly one fund request |
| T-WAL-10 | studio.client | wallet:absent → wallet:imported | Import accepts raw keys and keystores and refuses malformed JSON. | `agents/deepseek/ui/test/access-wallet.test.mjs` — import accepts raw keys and keystores and refuses invalid JSON |
| T-WAL-11 | studio.client | wallet:incoming → wallet:imported | An incoming wallet handoff requires the wallet password and clears the incoming marker. | `agents/deepseek/ui/test/access-wallet.test.mjs` — import incoming requires a password and clears the handoff |
| T-WAL-12 | studio.client | wallet:unlocked → wallet:locked | Lock clears the password and blocks export and fund. | `agents/deepseek/ui/test/access-wallet.test.mjs` — lock clears the password and blocks export and fund |
| T-WAL-13 | studio.client | wallet:locked → wallet:unlocked | Unlock verifies the password and only then exposes the address. | `agents/deepseek/ui/test/access-wallet.test.mjs` — unlock verifies the password and exposes the address |
| T-WAL-14 | studio.client | wallet:unlocked → wallet:unlocked | Re-download uses the cached ciphertext when present and otherwise re-exports. | `agents/deepseek/ui/test/access-wallet.test.mjs` — redownload uses the cached ciphertext and falls back to export |
| T-WAL-15 | studio.client | wallet:deployable → wallet:deployed | Deploy requires a fresh stored plan token and executes once. | `agents/deepseek/ui/test/access-wallet.test.mjs` — deploy requires a fresh plan token and executes once |
| T-WAL-16 | studio.client | network:any → network:switched | A network switch aborts the faucet and clears the plan, result and connected balance. | `agents/deepseek/ui/test/access-wallet.test.mjs` — network switch aborts the faucet and clears plan, result and balance |
| T-WAL-17 | studio.client | tenant:network → network:switched | A tenant network change aborts the faucet and resets derived state. | `agents/deepseek/ui/test/access-wallet.test.mjs` — tenant network change aborts the faucet and resets derived state |
| T-WAL-18 | studio.client | injected:disconnected → injected:connected | Connect calls only eth_requestAccounts, and disconnect removes the watcher. | `agents/deepseek/ui/test/access-wallet.test.mjs` — connect calls only eth_requestAccounts and disconnect removes the watcher |
| H-EXPORT-LOCKED | studio.host | — | Export requires an unlocked wallet. | `agents/deepseek/ui/test/host-wallet-transitions.test.mjs` — export-keystore returns 409 while locked |
| H-FUND-LOCKED | studio.host | — | Funding the deploy wallet requires an unlocked wallet. | `agents/deepseek/ui/test/host-wallet-transitions.test.mjs` — wallet fund returns 409 while locked |
| H-DEPLOY-LOCKED | studio.host | — | Deploy requires an unlocked wallet. | `agents/deepseek/ui/test/host-wallet-transitions.test.mjs` — wallet deploy returns 409 while locked |
| H-FUND-429 | studio.host | — | One in-flight fund request per network and address. | `agents/deepseek/ui/test/host-wallet-transitions.test.mjs` — a second concurrent fund returns 429 |
| H-FUND-ARGV | studio.host | — | Fund executes the stored plan with live flags only off devnet. | `agents/deepseek/ui/test/host-wallet-transitions.test.mjs` — fund executes the stored plan with live flags only off devnet |
| H-DEPLOY-TTL | studio.host | — | A deploy plan expires and can be executed only once. | `agents/deepseek/ui/test/host-wallet-transitions.test.mjs` — deploy plan expires and can be executed only once |
| H-BALANCE-1 | studio.host | — | Wallet status includes the balance only for an unlocked session. | `agents/deepseek/ui/test/host-wallet-transitions.test.mjs` — wallet status includes balance only for an unlocked session |
| H-NETWORK-1 | studio.host | — | The network route returns the devnet, testnet and mainnet profiles and rejects unknown networks. | `agents/deepseek/ui/test/host-wallet-transitions.test.mjs` — network route returns profiles and rejects unknown networks |
| H-SECRET-1 | studio.host | — | No wallet route returns a password, private key or keystore except the export route. | `agents/deepseek/ui/test/host-wallet-transitions.test.mjs` — no wallet route returns a password, key or ciphertext except export |
| H-SANITIZE-1 | studio.host | — | Wallet responses omit secret fields from CLI output. | `agents/deepseek/ui/test/host-wallet-transitions.test.mjs` — wallet responses omit secret fields from CLI output |
| C-FAUCET-OK | cli | — | faucet_drip parses an accepted drip. | `crates/rhobuilder-chain/tests/faucet_mock.rs` — faucet_drip_parses_an_accepted_drip |
| C-FAUCET-429 | cli | — | faucet_drip maps HTTP 429 to RateLimited. | `crates/rhobuilder-chain/tests/faucet_mock.rs` — faucet_drip_maps_429_to_RateLimited |
| C-FAUCET-500 | cli | — | faucet_drip maps a server refusal to FaucetRefused. | `crates/rhobuilder-chain/tests/faucet_mock.rs` — faucet_drip_maps_a_refusal_to_FaucetRefused |
| C-FAUCET-JSON | cli | — | faucet_drip refuses a non-JSON response. | `crates/rhobuilder-chain/tests/faucet_mock.rs` — faucet_drip_refuses_non_JSON |
| C-DEVNET-DEGRADED | cli | — | fund_devnet refuses a degraded node before invoking Docker. | `crates/rhobuilder-chain/src/funding.rs` — fund_devnet_refuses_a_degraded_node_before_docker |
| C-DEVNET-FAKE | cli | — | fund_devnet maps a fake validator deploy to a report. | `crates/rhobuilder-chain/src/funding.rs` — fund_devnet_maps_a_fake_validator_deploy_to_a_report |
| C-MAIN-PREHTTP | cli | — | A mainnet deploy plan refuses with zero connections observed. | `crates/rhobuilder-cli/tests/access_matrix.rs` — mainnet_deploy_plan_refuses_with_zero_connections |
| C-DEVNET-ADDR | cli | — | Devnet address-only funding is refused without a wallet. | `crates/rhobuilder-cli/tests/access_matrix.rs` — devnet_address_only_funding_is_refused |
| C-ERROR-COPY | cli | — | InvalidAddress and DevnetAddressOnly have specific error copy. | `crates/rhobuilder-cli/tests/access_matrix.rs` — InvalidAddress_and_DevnetAddressOnly_have_specific_hints |
| C-MATRIX | cli | — | The command capability matrix is devnet local-only, testnet gated and mainnet refused. | `crates/rhobuilder-cli/tests/access_matrix.rs` — network_capability_matrix_matches_devnet_local_only_testnet_gated_mainnet_refused |
| TP-RHOLO-BAL | template | — | readBalance parses ExprInt and refuses a non-numeric answer. | `templates/dapp/full/web/src/lib/rholo.test.ts` — readBalance parses ExprInt and refuses a non-numeric answer |
| TP-RHOLO-FAUCET | template | — | requestFaucet maps 429 retryAfter and ok:false. | `templates/dapp/full/web/src/lib/rholo.test.ts` — requestFaucet maps 429 retryAfter and ok:false |
| TP-RHOLO-FLOW | template | — | runFaucetFlow waits for a balance increase and never trusts a deploy id. | `templates/dapp/full/web/src/lib/rholo.test.ts` — runFaucetFlow waits for a balance increase and never trusts a deploy id |
| TP-RHOLO-ABORT | template | — | runFaucetFlow cancels on abort and times out. | `templates/dapp/full/web/src/lib/rholo.test.ts` — runFaucetFlow cancels on abort and times out |
| TP-EIP-READONLY | template | — | requestAccounts calls only eth_requestAccounts. | `templates/dapp/full/web/src/lib/eip1193.test.ts` — requestAccounts calls only eth_requestAccounts |
| TP-EIP-WATCH | template | — | watchInjectedProvider removes both listeners. | `templates/dapp/full/web/src/lib/eip1193.test.ts` — watchInjectedProvider removes both listeners |
| TP-REV-MAP | template | — | revAddressOfEthAddress matches the CLI address and rejects a mutated checksum. | `templates/dapp/full/web/src/lib/rev.test.ts` — revAddressOfEthAddress matches the CLI address and rejects a mutated checksum |
| TP-COMP-CONNECT | template | — | WalletAccess renders the derived address and balance. | `templates/dapp/full/web/src/components/WalletAccess.test.tsx` — WalletAccess renders the derived address and balance |
| TP-COMP-SWITCH | template | — | A network switch aborts the faucet and clears the balance. | `templates/dapp/full/web/src/components/WalletAccess.test.tsx` — a network switch aborts the faucet and clears the balance |
| TP-COMP-FAUCET | template | — | Cancel and Retry drive the faucet state machine. | `templates/dapp/full/web/src/components/WalletAccess.test.tsx` — cancel and retry drive the faucet state machine |
| TP-SCAN | template | — | Template source contains no signing or transaction RPC outside the read-only allowlist. | `templates/dapp/full/web/src/lib/eip1193.test.ts` — template source contains no signing or transaction RPC outside the read-only allowlist |
| T-HOST-1 | public.host | — | OAuth login finds or creates an account, binds the subject, issues a session and proxies only that account instance. | `deploy/public-hosting/test/server.test.mjs` — OAuth login binds the subject, issues a session and proxies only that user's instance |
| T-HOST-2 | public.host | — | Host, Origin, OAuth state and verified-identity admission are enforced at the control plane. | `deploy/public-hosting/test/server.test.mjs` — Host, Origin, OAuth state and verified identity admission are enforced |
| T-HOST-3 | public.host | — | Studio sign-out clears the control-plane session and an upstream 401 re-auths once. | `deploy/public-hosting/test/server.test.mjs` — the studio sign-out route clears the control-plane session; upstream 401 re-auths once |
| T-HOST-4 | public.host | — | WebSocket upgrades require Origin and the session and are proxied to the user instance. | `deploy/public-hosting/test/server.test.mjs` — WebSocket upgrades require Origin and the session and are proxied to the user instance |
| T-HOST-5 | public.host | — | An idle instance is stopped while an open WebSocket keeps it warm. | `deploy/public-hosting/test/instances.test.mjs` — an idle instance is stopped; an open WebSocket keeps it alive |
| T-HOST-6 | public.host | — | An instance that never publishes a launch URL fails closed and is stopped. | `deploy/public-hosting/test/instances.test.mjs` — an instance that never publishes a launch URL fails closed and is stopped |
| T-HOST-7 | public.host | — | World-readable OAuth or session secrets are refused at launch. | `deploy/public-hosting/test/launch-check.test.mjs` — world-readable secret files are refused |
| T-HOST-8 | public.host | — | Accounts are created automatically by sign-in and admin only moderates them; runtime env files hold no secrets. | `deploy/public-hosting/test/admin.test.mjs` — accounts are created by sign-in and admin only moderates them |
| T-HOST-9 | public.host | — | The public launch script starts the real control-plane process from config and routes OAuth sessions to per-user upstreams. | `deploy/public-hosting/test/process.test.mjs` — the public control-plane runtime starts the service and routes real OAuth sessions |
| T-HOST-10 | public.host | — | Public-hosting systemd, nginx, sudoers, config example and launcher stay aligned with launch_dsh flags and helper/config defaults. | `deploy/public-hosting/test/artifacts.test.mjs` — public hosting artifacts match the launcher, config and helper contract |
| T-HOST-11 | public.host | — | The root instance helper accepts only fixed actions and valid ids and reads only a validated per-user launch URL. | `tools/tests/test_instancectl.py` — test_start_status_stop_use_the_fixed_unit_only |
| T-HOST-12 | public.host | — | The release package includes the public launcher, control plane, helper, units and config examples with executable modes. | `tools/tests/test_public_host_package.py` — test_release_includes_public_hosting_artifacts |
| T-HOST-13 | public.host | — | Owner admin routes derive authority from the verified account email or provider subject configured in public.json, refuse non-admins and Origin-less mutations, and protect the owner from self-disable or self-remove. | `deploy/public-hosting/test/admin-http.test.mjs` — owner admin routes require config-derived admin identity and refuse self-action |
| T-HOST-14 | public.host | — | Runtime launch settings persist in the account database, override the config default immediately, reset to the config default, and bypass or restore the starting interstitial accordingly. | `deploy/public-hosting/test/admin-http.test.mjs` — runtime launch settings persist, apply immediately and reset to config |
| T-HOST-15 | public.host | — | Anyone can send bounded, proof-of-work-checked feedback without a session; only a config-derived admin can read, mark or delete it. | `deploy/public-hosting/test/feedback.test.mjs` — anyone can send feedback but only an admin can read, mark or delete it |
| T-HOST-16 | public.host | — | An admin who signs in while feedback is unread sees a notice with links to the inbox and the studio; other accounts never do. | `deploy/public-hosting/test/feedback.test.mjs` — an admin is told about unread feedback at sign-in and nobody else is |

## Invariants

| Id | Claim | Fails if | Test |
|---|---|---|---|
| I-IND-1 | A missing wallet never blocks the composer. | The composer block includes a wallet condition. | `agents/deepseek/ui/test/access-independence.test.mjs` — a missing wallet never blocks the composer |
| I-IND-2 | A configured but locked wallet neither opens setup nor blocks chat. | A locked wallet is treated as first-run or as a chat blocker. | `agents/deepseek/ui/test/access-independence.test.mjs` — a locked wallet does not open setup and does not block chat |
| I-IND-3 | A provider failure keeps the wallet section visible. | A provider error suppresses the wallet card. | `agents/deepseek/ui/test/access-independence.test.mjs` — provider failure keeps the wallet section |
| I-IND-4 | A wallet failure keeps the provider section visible. | A wallet error suppresses the provider section. | `agents/deepseek/ui/test/access-independence.test.mjs` — wallet failure keeps the provider section |
| I-IND-5 | Skipping either path leaves the other visible. | A skip hides the other path. | `agents/deepseek/ui/test/access-independence.test.mjs` — skipping either path leaves the other visible |
| I-IND-6 | Full access requires a routable provider and a deployable wallet; an injected wallet does not satisfy deployable. | The complete predicate accepts either missing or an injected connection. | `agents/deepseek/ui/test/access-independence.test.mjs` — full access requires a routable provider and a deployable wallet |
| I-EXT-1 | The injected wallet is read-only: only eth_requestAccounts is called, never a signing, transaction or chain-switching method. | Any forbidden provider method is invoked. | `agents/deepseek/ui/test/access-wallet.test.mjs` — connect calls only eth_requestAccounts and disconnect removes the watcher |
| I-SECRET-1 | No wallet route returns a password, private key or keystore except the export route. | A secret appears in general wallet state or a non-export response. | `agents/deepseek/ui/test/host-wallet-transitions.test.mjs` — no wallet route returns a password, key or ciphertext except export |
| I-NOTRUN-1 | A check that cannot reach a healthy node is not_run exit 2, never pass. | An unreachable node yields exit 0 or a pass record. | `tools/tests/test_access_network.py` — test_an_unreachable_node_reports_not_run_and_exits_2 |
| I-HOST-1 | A per-user instance env file carries no provider API key or secret. | A provider key, client secret or session secret appears in the instance env. | `deploy/public-hosting/test/admin.test.mjs` — runtime env text carries only non-secret public facts and a sanitized label |
| I-HOST-2 | One user session cannot reach another user instance or see another browser session cookie. | A session reaches a different upstream, or the public session cookie is forwarded to DSH. | `deploy/public-hosting/test/server.test.mjs` — OAuth login binds the subject, issues a session and proxies only that user's instance |

## Network claims

| Id | Claim | Fails if | Test |
|---|---|---|---|
| N-DEV-1 | Devnet allows local validator funding and deploy and exposes no public faucet. | The public faucet is offered on devnet or deploy is refused. | `agents/deepseek/ui/test/access-network.test.mjs` — devnet allows local funding and deploy and exposes no public faucet |
| N-TEST-1 | Testnet reads the balance and requests the faucet for an address without the deploy key. | A wallet key is required for a balance read or address faucet. | `agents/deepseek/ui/test/access-network.test.mjs` — testnet reads balance and requests the faucet for an address without a wallet |
| N-TEST-2 | A testnet deploy needs a stage record and live approval. | A deploy proceeds without --allow-live and the confirmation token. | `crates/rhobuilder-cli/tests/access_matrix.rs` — testnet_deploy_needs_a_stage_record_and_live_approval |
| N-MAIN-1 | Mainnet is refused before any node connection. | Any TCP connection is observed or the exit is not a refusal. | `crates/rhobuilder-cli/tests/access_matrix.rs` — mainnet_is_refused_before_any_node_connection |
| N-SWITCH-1 | A network change aborts in-flight work and clears derived state. | A stale faucet, plan or balance survives the change. | `agents/deepseek/ui/test/access-network.test.mjs` — a network change aborts in-flight work and clears derived state |
| N-FAUCET-1 | The address-only faucet executes without a campaign file while a deploy is refused before execution. | The faucet requires a campaign, or the deploy path proceeds without its gates. | `crates/rhobuilder-cli/tests/access_matrix.rs` — the_faucet_works_without_a_campaign_while_a_deploy_is_gated |
| N-NOTRUN-1 | An unreachable node reports not_run and exits 2, never pass. | The command exits 0 or records a pass without a node. | `tools/tests/test_access_network.py` — test_an_unreachable_node_reports_not_run_and_exits_2 |

## Agent rules

| Id | Claim | Fails if | Test |
|---|---|---|---|
| R-AGENTS | The generated AGENTS.md contains the read-only and no-signing rules. | A required anchor is missing. | `tools/tests/test_check_agent_rules.py` — test_the_generated_AGENTS_md_contains_the_read_only_and_no_signing_rules |
| R-PLUGIN | The plugin tool snapshot has no wallet, fund or execute tool. | A new tool matches a forbidden name. | `tools/tests/test_check_agent_rules.py` — test_the_plugin_tool_snapshot_has_no_wallet_fund_or_execute_tools |
| R-MCP | The MCP tool snapshot has no signing or execution tool. | A forbidden tool appears. | `tools/tests/test_check_agent_rules.py` — test_the_MCP_tool_snapshot_has_no_signing_or_execution_tools |
| R-TEMPLATE | Template sources contain no signing RPC outside the allowlist. | A forbidden RPC string appears. | `tools/tests/test_check_agent_rules.py` — test_template_sources_contain_no_signing_rpc_outside_the_allowlist |
| R-NOTRUN | run_suites exits 2 without the devnet opt-in and never 0. | It exits 0 or writes a pass record. | `tools/tests/test_check_agent_rules.py` — test_run_suites_exits_2_without_RHOBUILDER_DEVNET_and_never_0 |
| R-NETWORK | The network harness passes in fake mode and returns not_run when live targets are unreachable. | Fake mode needs a network or live-unreachable returns 0. | `tools/tests/test_access_network.py` — test_the_network_harness_passes_in_fake_mode_and_returns_not_run_when_live_targets_are_unreachable |

## Binding

Every claim above carries an adjacent `@access:<ID>` tag on the named test. The
checker fails on a claim with no tag, a tag with no claim, a renamed test, an
undeclared route or tool, a stale rendered page, or a zero count. A test that did
not run is not a pass.
