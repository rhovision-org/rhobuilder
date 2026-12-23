# Specification coverage

> Generated from `spec/sources.json`, the domain ledgers and the check catalog by
> `tools/check_spec_coverage.py`. Edit the inputs, then run `make spec-render`.
> Hand edits to this page fail the checker.

- Classified files: 505 (68 governing documents, 437 code surfaces, 0 exclusions).
- Commitments: 157 (157 with executable evidence, 0 with an owned gap).

| Claim | Domain | Norm | Owners | Evidence | Status |
|---|---|---|---|---|---|
| `C-DEVNET-ADDR` | access | `docs/src/access-model.md` | — | `devnet_address_only_funding_is_refused` | bound |
| `C-DEVNET-DEGRADED` | access | `docs/src/access-model.md` | — | `fund_devnet_refuses_a_degraded_node_before_docker` | bound |
| `C-DEVNET-FAKE` | access | `docs/src/access-model.md` | — | `fund_devnet_maps_a_fake_validator_deploy_to_a_report` | bound |
| `C-ERROR-COPY` | access | `docs/src/access-model.md` | — | `InvalidAddress_and_DevnetAddressOnly_have_specific_hints` | bound |
| `C-FAUCET-429` | access | `docs/src/access-model.md` | — | `faucet_drip_maps_429_to_RateLimited` | bound |
| `C-FAUCET-500` | access | `docs/src/access-model.md` | — | `faucet_drip_maps_a_refusal_to_FaucetRefused` | bound |
| `C-FAUCET-JSON` | access | `docs/src/access-model.md` | — | `faucet_drip_refuses_non_JSON` | bound |
| `C-FAUCET-OK` | access | `docs/src/access-model.md` | — | `faucet_drip_parses_an_accepted_drip` | bound |
| `C-MAIN-PREHTTP` | access | `docs/src/access-model.md` | — | `mainnet_deploy_plan_refuses_with_zero_connections` | bound |
| `C-MATRIX` | access | `docs/src/access-model.md` | — | `network_capability_matrix_matches_devnet_local_only_testnet_gated_mainnet_refused` | bound |
| `H-BALANCE-1` | access | `docs/src/access-model.md` | — | `wallet status includes balance only for an unlocked session` | bound |
| `H-DEPLOY-LOCKED` | access | `docs/src/access-model.md` | — | `wallet deploy returns 409 while locked` | bound |
| `H-DEPLOY-TTL` | access | `docs/src/access-model.md` | — | `deploy plan expires and can be executed only once` | bound |
| `H-EXPORT-LOCKED` | access | `docs/src/access-model.md` | — | `export-keystore returns 409 while locked` | bound |
| `H-FUND-429` | access | `docs/src/access-model.md` | — | `a second concurrent fund returns 429` | bound |
| `H-FUND-ARGV` | access | `docs/src/access-model.md` | — | `fund executes the stored plan with live flags only off devnet` | bound |
| `H-FUND-LOCKED` | access | `docs/src/access-model.md` | — | `wallet fund returns 409 while locked` | bound |
| `H-NETWORK-1` | access | `docs/src/access-model.md` | — | `network route returns profiles and rejects unknown networks` | bound |
| `H-SANITIZE-1` | access | `docs/src/access-model.md` | — | `wallet responses omit secret fields from CLI output` | bound |
| `H-SECRET-1` | access | `docs/src/access-model.md` | — | `no wallet route returns a password, key or ciphertext except export` | bound |
| `I-EXT-1` | access | `docs/src/access-model.md` | — | `connect calls only eth_requestAccounts and disconnect removes the watcher` | bound |
| `I-HOST-1` | access | `docs/src/access-model.md` | — | `runtime env text carries only non-secret public facts and a sanitized label` | bound |
| `I-HOST-2` | access | `docs/src/access-model.md` | — | `OAuth login binds the subject, issues a session and proxies only that user's instance` | bound |
| `I-IND-1` | access | `docs/src/access-model.md` | — | `a missing wallet never blocks the composer` | bound |
| `I-IND-2` | access | `docs/src/access-model.md` | — | `a locked wallet does not open setup and does not block chat` | bound |
| `I-IND-3` | access | `docs/src/access-model.md` | — | `provider failure keeps the wallet section` | bound |
| `I-IND-4` | access | `docs/src/access-model.md` | — | `wallet failure keeps the provider section` | bound |
| `I-IND-5` | access | `docs/src/access-model.md` | — | `skipping either path leaves the other visible` | bound |
| `I-IND-6` | access | `docs/src/access-model.md` | — | `full access requires a routable provider and a deployable wallet` | bound |
| `I-NOTRUN-1` | access | `docs/src/access-model.md` | — | `test_an_unreachable_node_reports_not_run_and_exits_2` | bound |
| `I-SECRET-1` | access | `docs/src/access-model.md` | — | `no wallet route returns a password, key or ciphertext except export` | bound |
| `IF-ADMIN-PROVISION` | interfaces | `docs/src/public-hosting.md` | `deploy/public-hosting/admin.mjs` (`runAdmin`) | `accounts are created by sign-in and admin only moderates them`, `runtime env text carries only non-secret public facts and a sanitized label` | bound |
| `IF-CHECKER-FIXTURES` | interfaces | `docs/src/testing.md` | `tools/check_state_model.py` (`check`), `tools/auth_model.py` (`check`), `tools/check_registry.py` (`check`), `tools/package_release.py` (`check_layout`) | `test_missing_counterexample_fails`, `test_stale_completion_must_not_change_authority_state` (+2) | bound |
| `IF-HEALTH-WAIT` | interfaces | `docs/src/public-hosting.md` | `deploy/public-hosting/src/health-wait.mjs` (`waitForHealth`) | `health wait checks the loopback listener with the configured public Host` | bound |
| `IF-INSTANCECTL` | interfaces | `docs/src/public-hosting.md` | `deploy/public-hosting/instancectl.py` (`ACTIONS`) | `public hosting artifacts match the launcher, config and helper contract` | bound |
| `IF-LAUNCH-ENTRY` | interfaces | `docs/src/hosting.md` | `launch-local.sh` (`launch-local`) | `launch-local refuses server deployment options` | bound |
| `IF-OAUTH-IDENTITY` | interfaces | `docs/src/public-hosting.md` | `deploy/public-hosting/src/oauth.mjs` (`fetchIdentity`) | `GitHub exchange verifies the code and requires a verified email`, `Google identity preserves the verified flag` | bound |
| `IF-PUBLIC-CONFIG` | interfaces | `docs/src/public-hosting.md` | `deploy/public-hosting/src/launch-check.mjs` (`checkLaunchConfig`), `deploy/public-hosting/src/config.mjs` (`normalizeConfig`) | `world-readable secret files are refused`, `a valid https config with 0600 secrets passes the launch check` | bound |
| `IF-PUBLIC-DEPLOY` | interfaces | `docs/src/public-hosting.md` | `deploy-public.sh` (`systemctl restart rhobuilder-public`) | `deploy-public is an operator command with its own help and no studio path` | bound |
| `IF-PUBLIC-INSTALL` | interfaces | `docs/src/public-hosting.md` | `deploy/public-hosting/install.sh` (`rhobuilder-instancectl`) | `public hosting artifacts match the launcher, config and helper contract` | bound |
| `IF-ROUTE-SURFACE` | interfaces | `docs/src/studio-spec.md` | `tools/check_access_intent.py` (`extract_surfaces`) | `test_an_undeclared_non_wallet_route_fails`, `test_an_undeclared_cli_command_fails` | bound |
| `IF-SKILL-ROOT` | interfaces | `docs/src/studio-spec.md` | `agents/deepseek/ui/index.js` (`containedSkillRoot`) | `studio skill roots refuse symlink escapes before writing` | bound |
| `KS-1` | security | `docs/src/key-security.md` | `agents/deepseek/ui/index.js` (`installMemoryCredentials`), `tools/launch_dsh.py` (`child_env`) | `memory credential mode purges legacy file refs and never writes keys to disk`, `memory credential mode explains process-only storage and never uses browser storage` (+1) | bound |
| `KS-2` | security | `docs/src/key-security.md` | `agents/deepseek/plugin/credentials.js` (`installCredentialGuard`), `agents/deepseek/plugin/credentials.js` (`installMemoryCredentials`), `tools/key_boundary_smoke.py` (`probe_bash_namespace`) | `agent file and search tools cannot read process, home or outside paths`, `memory credential seam reads a launch socket and never exposes it in state` (+2) | bound |
| `KS-3` | security | `docs/src/key-security.md` | `deploy/public-hosting/src/proxy.mjs` (`proxyHttp`), `deploy/public-hosting/src/server.mjs` (`createPublicServer`) | `the public control-plane runtime starts the service and routes real OAuth sessions` | bound |
| `KS-4` | security | `docs/src/key-security.md` | `tools/launch_dsh.py` (`prepare_provider_key_source`), `tools/launch_dsh.py` (`validate_provider_key_approval`), `tools/check_provider_credential.py` (`check`) | `test_explicit_launch_key_source_uses_a_one_shot_descriptor`, `test_hosted_persistent_source_requires_an_approval_record` (+3) | bound |
| `KS-5` | security | `docs/src/key-security.md` | `crates/rhobuilder-chain/src/wallet.rs` (`validate_password`), `crates/rhobuilder-chain/src/wallet.rs` (`write_private_atomic`) | `kdf_cost_is_pinned_and_weak_raw_import_passwords_are_refused`, `unlock_upgrades_a_legacy_low_cost_wallet_atomically` | bound |
| `KS-6` | security | `docs/src/key-security.md` | `deploy/public-hosting/src/oauth.mjs` (`exchangeCode`), `deploy/public-hosting/src/config.mjs` (`secretValue`), `deploy/public-hosting/instancectl.py` (`env_stat.st_mode`) | `GitHub exchange verifies the code and requires a verified email`, `test_env_file_group_readable_is_refused` (+1) | bound |
| `KS-7` | security | `docs/src/key-security.md` | `tools/check_spec_coverage.py` (`load_claims`), `tools/check_security_change.py` (`check_change`) | `test_matching_tree_passes`, `test_sensitive_change_requires_a_security_record` | bound |
| `N-DEV-1` | access | `docs/src/access-model.md` | — | `devnet allows local funding and deploy and exposes no public faucet` | bound |
| `N-FAUCET-1` | access | `docs/src/access-model.md` | — | `the_faucet_works_without_a_campaign_while_a_deploy_is_gated` | bound |
| `N-MAIN-1` | access | `docs/src/access-model.md` | — | `mainnet_is_refused_before_any_node_connection` | bound |
| `N-NOTRUN-1` | access | `docs/src/access-model.md` | — | `test_an_unreachable_node_reports_not_run_and_exits_2` | bound |
| `N-SWITCH-1` | access | `docs/src/access-model.md` | — | `a network change aborts in-flight work and clears derived state` | bound |
| `N-TEST-1` | access | `docs/src/access-model.md` | — | `testnet reads balance and requests the faucet for an address without a wallet` | bound |
| `N-TEST-2` | access | `docs/src/access-model.md` | — | `testnet_deploy_needs_a_stage_record_and_live_approval` | bound |
| `PR-CROSS-DOMAIN` | protocols | `docs/src/risks.md` | `crates/rhobuilder-chain/tests/signing_safety.rs` (`a_cached_entry_for_another_genesis_is_refused_without_posting`), `tools/sdk_signing_test.py` (`REQUIRED_TESTS`) | `a_cached_entry_for_another_genesis_is_refused_without_posting`, `test_missing_required_safety_test_fails` | bound |
| `PR-EVIDENCE-RECORD` | protocols | `docs/src/evidence.md` | `docs/src/evidence/p5-devnet.json` (`historical-record`), `tools/check_evidence_records.py` (`check`) | `test_missing_authority_marker_fails` | bound |
| `PR-FAUCET` | protocols | `docs/src/wallet.md` | `crates/rhobuilder-chain/src/funding.rs` (`faucet_plan`) | `faucet_plan_is_one_drip` | bound |
| `PR-FINALITY` | protocols | `docs/src/baseline.md` | `crates/rhobuilder-chain/src/executor.rs` (`gate_outcome`) | `a_provisional_success_is_not_accepted` | bound |
| `PR-FORMAL-AXIOM` | protocols | `docs/src/formal.md` | `formal/lean/RhoApp/RhoApp/Audit.lean` (`#print axioms`), `tools/check_rhoapp_axioms.py` (`audit`) | `test_sorry_and_unexpected_axioms_fail` | bound |
| `PR-FORMAL-EXAMPLE` | protocols | `docs/src/formal.md` | `tools/check_formal_example.py` (`check`), `templates/dapp/examples/bookable-service/spec/flows/core.yaml` (`voteOnce`) | `test_example_overlays_the_scaffold_layout` | bound |
| `PR-GATE-PARITY` | protocols | `docs/src/gates.md` | `gates/check_obligations.py` (`main`), `crates/rhobuilder-core/src/formal.rs` (`obligations`), `fixtures/formal/obligation-parity.json` (`obligation-parity`) | `test_python_gate_matches_shared_golden_vectors`, `obligations_match_the_shared_golden_vectors` | bound |
| `PR-GENESIS` | protocols | `docs/src/security.md` | `crates/rhobuilder-chain/src/lib.rs` (`signing_identity`) | `wrong_genesis_is_a_hard_failure`, `signing_identity_pins_shard_and_genesis` | bound |
| `PR-MAINNET` | protocols | `docs/src/wallet.md` | `crates/rhobuilder-chain/src/lib.rs` (`probe`) | `mainnet_is_gated_before_http` | bound |
| `PR-NO-RETRY` | protocols | `docs/src/risks.md` | `crates/rhobuilder-chain/tests/signing_safety.rs` (`an_unknown_deploy_status_is_not_retried_by_posting_again`) | `an_unknown_deploy_status_is_not_retried_by_posting_again` | bound |
| `PR-PIN-PLACEHOLDER` | protocols | `docs/src/registry.md` | `registry/primitives.json` (`TBD-review-required`), `tools/check_registry.py` (`placeholder pin and must stay unverified`) | `test_placeholder_pins_are_never_marked_verified` | bound |
| `PR-REGISTRY-SCHEMA` | protocols | `docs/src/registry.md` | `registry/schema.json` (`rhobuilder.registry/v1`), `tools/check_registry.py` (`validate_schema`) | `test_unknown_primitive_property_fails`, `test_committed_registry_matches_its_schema` | bound |
| `PR-STAGE-DRIFT` | protocols | `docs/src/stages.md` | `stages.toml` (`rhobuilder.stages/v1`), `tools/check_stages.py` (`rust_stages`) | `test_a_changed_requirement_is_detected` | bound |
| `R-AGENTS` | access | `docs/src/access-model.md` | — | `test_the_generated_AGENTS_md_contains_the_read_only_and_no_signing_rules` | bound |
| `R-MCP` | access | `docs/src/access-model.md` | — | `test_the_MCP_tool_snapshot_has_no_signing_or_execution_tools` | bound |
| `R-NETWORK` | access | `docs/src/access-model.md` | — | `test_the_network_harness_passes_in_fake_mode_and_returns_not_run_when_live_targets_are_unreachable` | bound |
| `R-NOTRUN` | access | `docs/src/access-model.md` | — | `test_run_suites_exits_2_without_RHOBUILDER_DEVNET_and_never_0` | bound |
| `R-PLUGIN` | access | `docs/src/access-model.md` | — | `test_the_plugin_tool_snapshot_has_no_wallet_fund_or_execute_tools` | bound |
| `R-TEMPLATE` | access | `docs/src/access-model.md` | — | `test_template_sources_contain_no_signing_rpc_outside_the_allowlist` | bound |
| `SM-AUTH-001` | state | `docs/src/auth-process-model.md` | `agents/deepseek/ui/index.js` (`entryHandler`), `agents/deepseek/ui/index.js` (`authRequiredResponse`) | `every DSH index path shares the entry handler and never relays a raw denial`, `an upstream readResource 401 becomes the branded sign-in page` (+2) | bound |
| `SM-AUTH-002` | state | `docs/src/auth-process-model.md` | `deploy/public-hosting/src/proxy.mjs` (`proxyHttp`), `deploy/public-hosting/src/proxy.mjs` (`proxyUpgrade`) | `proxyHttp normalizes a second upstream 401 instead of piping DSH text`, `proxyHttp writes structured signed-out JSON when reauth yields no cookie` (+1) | bound |
| `SM-AUTH-003` | state | `docs/src/auth-process-model.md` | `agents/deepseek/ui/index.js` (`ENTRY_PATHS`) | `a token on a noncanonical entry path redirects to the canonical root` | bound |
| `SM-AUTH-004` | state | `docs/src/auth-process-model.md` | `agents/deepseek/ui/index.js` (`admitRequest`) | `a throwing admission API fails closed with structured auth state` | bound |
| `SM-EVT-001` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/instance-state.mjs` (`reduceInstance`), `deploy/public-hosting/src/instances.mjs` (`runStart`) | `a stop during start prevents the old completion from publishing the instance`, `a reauth that finishes after a restart cannot overwrite the newer cookie` | bound |
| `SM-EVT-002` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/instances.mjs` (`runStart`) | `an instance that never publishes a launch URL fails closed and is stopped` | bound |
| `SM-FEED-001` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/feedback.mjs` (`createFeedback`), `deploy/public-hosting/src/accounts.mjs` (`addFeedback`) | `a solved challenge stores exactly one message`, `feedback is limited per address, per hour and in total` | bound |
| `SM-IDENT-001` | state | `docs/src/auth-process-model.md` | `deploy/public-hosting/src/accounts.mjs` (`createAccountStore`), `deploy/public-hosting/src/server.mjs` (`sessionOrReject`), `deploy/public-hosting/src/instances.mjs` (`beginStart`) | `removing and re-adding a user id revokes old sessions and never reuses the old instance` | bound |
| `SM-INST-001` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/instance-state.mjs` (`reduceInstance`) | `the pure model only publishes a completion for the current generation` | bound |
| `SM-INST-002` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/instances.mjs` (`beginStart`) | `a starting instance consumes capacity and concurrent admission does not exceed maxActive`, `two concurrent admissions cannot evict the same idle instance` (+1) | bound |
| `SM-INST-003` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/instances.mjs` (`runStart`) | `a request arriving during a stop waits for it and then starts a fresh generation` | bound |
| `SM-INST-004` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/instances.mjs` (`beginStart`) | `a stop during start prevents the old completion from publishing the instance` | bound |
| `SM-INST-005` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/instances.mjs` (`sweep`) | `an idle instance is stopped; an open WebSocket keeps it alive` | bound |
| `SM-INST-006` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/instances.mjs` (`reauth`) | `reauth is shared per generation`, `a reauth that finishes after a restart cannot overwrite the newer cookie` | bound |
| `SM-LAUNCH-001` | state | `docs/src/state-model.md` | `deploy/hosting/run.sh` (`rm -f -- "$url_file"`), `deploy/public-hosting/src/instances.mjs` (`runStart`) | `the launcher removes a stale URL and publishes its own atomically at 0600`, `a stale or wrong-port launch URL is never accepted` | bound |
| `SM-LAUNCH-002` | state | `docs/src/state-model.md` | `deploy/hosting/run.sh` (`mktemp`) | `the launcher removes a stale URL and publishes its own atomically at 0600` | bound |
| `SM-LAUNCH-003` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/instances.mjs` (`validateLaunchUrl`) | `a stale or wrong-port launch URL is never accepted` | bound |
| `SM-OAUTH-001` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/server.mjs` (`oauthStates`) | `Host, Origin, OAuth state and verified identity admission are enforced` | bound |
| `SM-OAUTH-002` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/server.mjs` (`sessions.create`) | `OAuth login binds the subject, issues a session and proxies only that user's instance` | bound |
| `SM-RECOVER-001` | state | `docs/src/auth-process-model.md` | `deploy/public-hosting/src/instances.mjs` (`reauth`) | `a rotated launch token restarts the instance once and returns a fresh cookie` | bound |
| `SM-SESS-001` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/sessions.mjs` (`countForUser`) | `logout destroys the session and tampered cookies are refused` | bound |
| `SM-SESS-002` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/server.mjs` (`countForUser`) | `signing out the last session stops the user's instance; another session keeps it` | bound |
| `SM-SESS-003` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/server.mjs` (`reconcilePresence`) | `an expired session is reconciled by stopping the instance with no remaining session` | bound |
| `SM-SESS-004` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/server.mjs` (`reconcileStartup`) | `control-plane startup stops units left running by a previous process` | bound |
| `SM-SET-001` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/settings.mjs` (`resolveSetting`), `deploy/public-hosting/src/accounts.mjs` (`setSetting`), `deploy/public-hosting/src/accounts.mjs` (`deleteSetting`) | `runtime launch settings persist, apply immediately and reset to config` | bound |
| `SM-STORE-001` | state | `docs/src/state-model.md` | `deploy/public-hosting/src/accounts.mjs` (`createAccountStore`) | `the account database is private and sessions survive a reopen` | bound |
| `SM-UI-001` | state | `docs/src/auth-process-model.md` | `agents/deepseek/ui/client.js` (`classifyHealth`) | `a capacity 503 is a retryable busy state, not a sign-in loop` | bound |
| `SM-WALLET-001` | state | `docs/src/state-model.md` | `agents/deepseek/ui/wallet-session.mjs` (`acquire`) | `an operation lease snapshots the secret and releases its own copy`, `lock refuses new leases, drains held ones, then forgets the secret` | bound |
| `SM-WALLET-002` | state | `docs/src/state-model.md` | `agents/deepseek/ui/wallet-session.mjs` (`remember`) | `a completion from before a lock or newer unlock cannot restore stale state` | bound |
| `SM-WALLET-003` | state | `docs/src/state-model.md` | `agents/deepseek/ui/wallet-session.mjs` (`lock`) | `a lock that cannot drain reports the wallet still in use`, `an operation lease snapshots the secret and releases its own copy` | bound |
| `T-HOST-1` | access | `docs/src/access-model.md` | — | `OAuth login binds the subject, issues a session and proxies only that user's instance` | bound |
| `T-HOST-10` | access | `docs/src/access-model.md` | — | `public hosting artifacts match the launcher, config and helper contract` | bound |
| `T-HOST-11` | access | `docs/src/access-model.md` | — | `test_start_status_stop_use_the_fixed_unit_only` | bound |
| `T-HOST-12` | access | `docs/src/access-model.md` | — | `test_release_includes_public_hosting_artifacts` | bound |
| `T-HOST-13` | access | `docs/src/access-model.md` | — | `owner admin routes require config-derived admin identity and refuse self-action` | bound |
| `T-HOST-14` | access | `docs/src/access-model.md` | — | `runtime launch settings persist, apply immediately and reset to config` | bound |
| `T-HOST-15` | access | `docs/src/access-model.md` | — | `anyone can send feedback but only an admin can read, mark or delete it` | bound |
| `T-HOST-16` | access | `docs/src/access-model.md` | — | `an admin is told about unread feedback at sign-in and nobody else is` | bound |
| `T-HOST-2` | access | `docs/src/access-model.md` | — | `Host, Origin, OAuth state and verified identity admission are enforced` | bound |
| `T-HOST-3` | access | `docs/src/access-model.md` | — | `the studio sign-out route clears the control-plane session; upstream 401 re-auths once` | bound |
| `T-HOST-4` | access | `docs/src/access-model.md` | — | `WebSocket upgrades require Origin and the session and are proxied to the user instance` | bound |
| `T-HOST-5` | access | `docs/src/access-model.md` | — | `an idle instance is stopped; an open WebSocket keeps it alive` | bound |
| `T-HOST-6` | access | `docs/src/access-model.md` | — | `an instance that never publishes a launch URL fails closed and is stopped` | bound |
| `T-HOST-7` | access | `docs/src/access-model.md` | — | `world-readable secret files are refused` | bound |
| `T-HOST-8` | access | `docs/src/access-model.md` | — | `accounts are created by sign-in and admin only moderates them` | bound |
| `T-HOST-9` | access | `docs/src/access-model.md` | — | `the public control-plane runtime starts the service and routes real OAuth sessions` | bound |
| `T-PROV-1` | access | `docs/src/access-model.md` | — | `setup gate saves a provider key and closes when both paths are ready` | bound |
| `T-PROV-2` | access | `docs/src/access-model.md` | — | `setup gate validates key characters and endpoint before mutating settings` | bound |
| `T-PROV-3` | access | `docs/src/access-model.md` | — | `a saved provider with a model catalog unblocks the composer` | bound |
| `T-PROV-4` | access | `docs/src/access-model.md` | — | `provider skip keeps the wallet path visible and readiness warning` | bound |
| `T-PROV-5` | access | `docs/src/access-model.md` | — | `provider declarations failure renders retry and the wallet card` | bound |
| `T-PROV-6` | access | `docs/src/access-model.md` | — | `provider retry re-probes and clears the error` | bound |
| `T-PROV-7` | access | `docs/src/access-model.md` | — | `model catalog failure keeps the composer blocked with the catalog reason` | bound |
| `T-WAL-1` | access | `docs/src/access-model.md` | — | `create test wallet backs up before requesting test REV` | bound |
| `T-WAL-10` | access | `docs/src/access-model.md` | — | `import accepts raw keys and keystores and refuses invalid JSON` | bound |
| `T-WAL-11` | access | `docs/src/access-model.md` | — | `import incoming requires a password and clears the handoff` | bound |
| `T-WAL-12` | access | `docs/src/access-model.md` | — | `lock clears the password and blocks export and fund` | bound |
| `T-WAL-13` | access | `docs/src/access-model.md` | — | `unlock verifies the password and exposes the address` | bound |
| `T-WAL-14` | access | `docs/src/access-model.md` | — | `redownload uses the cached ciphertext and falls back to export` | bound |
| `T-WAL-15` | access | `docs/src/access-model.md` | — | `deploy requires a fresh plan token and executes once` | bound |
| `T-WAL-16` | access | `docs/src/access-model.md` | — | `network switch aborts the faucet and clears plan, result and balance` | bound |
| `T-WAL-17` | access | `docs/src/access-model.md` | — | `tenant network change aborts the faucet and resets derived state` | bound |
| `T-WAL-18` | access | `docs/src/access-model.md` | — | `connect calls only eth_requestAccounts and disconnect removes the watcher` | bound |
| `T-WAL-2` | access | `docs/src/access-model.md` | — | `create test wallet refuses short or mismatched passwords without a POST` | bound |
| `T-WAL-3` | access | `docs/src/access-model.md` | — | `a failed keystore export skips the faucet and keeps the download action` | bound |
| `T-WAL-4` | access | `docs/src/access-model.md` | — | `a cancelled keystore save skips the faucet and an anchor download is reported as requested` | bound |
| `T-WAL-5` | access | `docs/src/access-model.md` | — | `a deploy id alone does not fund; only a higher balance does` | bound |
| `T-WAL-6` | access | `docs/src/access-model.md` | — | `faucet rate limit maps retryAfter and offers retry` | bound |
| `T-WAL-7` | access | `docs/src/access-model.md` | — | `faucet refusal surfaces the node message` | bound |
| `T-WAL-8` | access | `docs/src/access-model.md` | — | `cancel aborts the faucet and a late state cannot overwrite it` | bound |
| `T-WAL-9` | access | `docs/src/access-model.md` | — | `a double click sends exactly one fund request` | bound |
| `TP-COMP-CONNECT` | access | `docs/src/access-model.md` | — | `WalletAccess renders the derived address and balance` | bound |
| `TP-COMP-FAUCET` | access | `docs/src/access-model.md` | — | `cancel and retry drive the faucet state machine` | bound |
| `TP-COMP-SWITCH` | access | `docs/src/access-model.md` | — | `a network switch aborts the faucet and clears the balance` | bound |
| `TP-EIP-READONLY` | access | `docs/src/access-model.md` | — | `requestAccounts calls only eth_requestAccounts` | bound |
| `TP-EIP-WATCH` | access | `docs/src/access-model.md` | — | `watchInjectedProvider removes both listeners` | bound |
| `TP-REV-MAP` | access | `docs/src/access-model.md` | — | `revAddressOfEthAddress matches the CLI address and rejects a mutated checksum` | bound |
| `TP-RHOLO-ABORT` | access | `docs/src/access-model.md` | — | `runFaucetFlow cancels on abort and times out` | bound |
| `TP-RHOLO-BAL` | access | `docs/src/access-model.md` | — | `readBalance parses ExprInt and refuses a non-numeric answer` | bound |
| `TP-RHOLO-FAUCET` | access | `docs/src/access-model.md` | — | `requestFaucet maps 429 retryAfter and ok:false` | bound |
| `TP-RHOLO-FLOW` | access | `docs/src/access-model.md` | — | `runFaucetFlow waits for a balance increase and never trusts a deploy id` | bound |
| `TP-SCAN` | access | `docs/src/access-model.md` | — | `template source contains no signing or transaction RPC outside the read-only allowlist` | bound |
