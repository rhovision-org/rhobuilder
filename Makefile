PY ?= python3
CARGO ?= cargo
NODE ?= node
MDBOOK ?= mdbook
SOURCE_ROOT ?= $(HOME)
DESIGN ?= fixtures/designs/booking.json

.PHONY: help check rust-check fmt clippy test plugin-test ui-test launcher-test \
	wallet-integration studio-smoke access-intent-check access-render feedback-test \
	agent-rules-check network-access-check network-live template-test public-host-test public-host-artifacts-check public-host-smoke public-host-ci state-check auth-check access-test \
	sdk-signing-check sdk-signing-test \
	docs docs-check doc-claims-check dsh-check registry-check registry-drift \
	vendor-install-check gates-check package-check chain-probe design-check design-refuse \
	scaffold-e2e mcp-test baseline-plan baseline-preflight devnet-status formal-check 	spec-check spec-render clean

help:
	@echo "rhobuilder targets:"
	@echo "  make check          fmt + clippy + rust tests + plugin tests + launcher tests + docs"
	@echo "  make rust-check     cargo fmt --check, clippy -D warnings, cargo test"
	@echo "  make plugin-test    node --test agents/deepseek/plugin/test"
	@echo "  make ui-test        check and test the rhobuilder DSH UI package"
	@echo "  make launcher-test  python unittest for tools/"
	@echo "  make wallet-integration  run the studio wallet routes against the real CLI"
	@echo "  make studio-smoke   opt-in: launch the studio and hit the wallet API"
	@echo "  make spec-check     classify specs/code and verify assurance claims and checks"
	@echo "  make security-change-check  require a change record for sensitive diffs"
	@echo "  make security-check spec-check + key-security MoC check"
	@echo "  make key-boundary-smoke real-DSH memory-only key and sandbox canary"
	@echo "  make security-real public-hosting real smoke + key boundary canary"
	@echo "  make spec-render    regenerate docs/src/spec-coverage.md from the ledgers"
	@echo "  make access-intent-check  bind access/intent.json to its tests and docs"
	@echo "  make access-render  regenerate docs/src/access-model.md from the intent"
	@echo "  make agent-rules-check  check the AGENTS.md, plugin/MCP and template rules"
	@echo "  make network-access-check  deterministic fake network matrix"
	@echo "  make network-live   opt-in read-only devnet/testnet probes (not in check)"
	@echo "  make template-test  install and run the generated dApp template tests"
	@echo "  make feedback-test  test the feedback form relay"
	@echo "  make public-host-test  test the public OAuth control plane and hosting artifacts"
	@echo "  make public-host-artifacts-check  validate units, nginx, sudoers and the launcher"
	@echo "  make public-host-smoke  opt-in real DSH two-user public smoke"
	@echo "  make public-host-ci  public-host unit, artifact, intent and doc-claim checks"
	@echo "  make state-check    state model registry plus concurrency and wallet-lease tests"
	@echo "  make access-test    intent + agent rules + fake network + template + public-host tests"
	@echo "  make sdk-signing-check list the pinned rcash-sdk signing tests"
	@echo "  make sdk-signing-test  run the pinned rcash-sdk signing tests"
	@echo "  make docs-check     mdBook build plus docs/README link/status check"
	@echo "  make doc-claims-check verify claimed counts and referenced paths"
	@echo "  make dsh-check      read-only DeepSeek Harness preflight"
	@echo "  make chain-probe    read-only testnet identity probe"
	@echo "  make registry-check validate the committed registry"
	@echo "  make registry-drift pinned-commit drift against $(SOURCE_ROOT)"
	@echo "  make vendor-install-check verify pinned vendored terms and hashes"
	@echo "  make gates-check    verify canonical gates and their vendored copies"
	@echo "  make package-check  verify the complete release package layout"
	@echo "  make design-check   validate $(DESIGN) and run the reuse gate"
	@echo "  make design-refuse  assert the duplicate-escrow fixture is refused"
	@echo "  make scaffold-e2e   generate the booking fixture and run its gates"
	@echo "  make baseline-plan  read-only testnet baseline plan"
	@echo "  make baseline-preflight read-only pins/roots/funding blockers"
	@echo "  make devnet-status  read-only local devnet container/node status"
	@echo "  make formal-check   P4: Lean RhoApp and per-dApp obligations"
	@echo "  make rhoapp-axioms  run and audit RhoApp #print axioms output"
	@echo "  make formal-example-check  build and audit the bookable-service Lean example"
	@echo "  make stages-check   verify readable stage TOMLs match the Rust definitions"
	@echo "  make evidence-check historical evidence records are not live authority"

check: rust-check plugin-test ui-test mcp-test launcher-test wallet-integration access-test sdk-signing-check state-check stages-check evidence-check spec-check security-change-check registry-check vendor-install-check gates-check package-check design-check docs-check doc-claims-check

rust-check: fmt clippy test

fmt:
	$(CARGO) fmt --all -- --check

clippy:
	$(CARGO) clippy --workspace --all-targets -- -D warnings

test:
	$(CARGO) test --workspace

plugin-test:
	$(NODE) --test agents/deepseek/plugin/test/*.test.mjs

ui-test:
	$(NODE) --check agents/deepseek/ui/index.js
	$(NODE) --check agents/deepseek/ui/client.js
	$(NODE) --test agents/deepseek/ui/test/*.test.mjs

mcp-test:
	$(NODE) --test mcp/test/*.test.mjs

launcher-test:
	$(PY) -m unittest discover -s tools/tests -v

wallet-integration:
	$(CARGO) build -p rhobuilder-cli
	RHOBUILDER_REAL_CLI=$(CURDIR)/target/debug/rhobuilder $(NODE) --test agents/deepseek/ui/test/wallet-real-cli.test.mjs

studio-smoke:
	$(PY) tools/studio_smoke.py

access-intent-check:
	$(PY) tools/check_access_intent.py --check

access-render:
	$(PY) tools/check_access_intent.py --render --write

agent-rules-check:
	$(PY) tools/check_agent_rules.py --check --json

network-access-check:
	$(PY) tools/access_network.py --fake --json

network-live:
	$(PY) tools/access_network.py --live --json

template-test:
	npm --prefix templates/dapp/full/web ci --no-audit --no-fund
	npm --prefix templates/dapp/full/web test

feedback-test:
	$(NODE) --test deploy/feedback/test/*.test.mjs

public-host-test: feedback-test
	npm --prefix deploy/public-hosting test
	for f in deploy/public-hosting/src/*.mjs deploy/public-hosting/admin.mjs; do node --check "$$f"; done
	$(PY) -m unittest tools.tests.test_instancectl tools.tests.test_public_host_package -v
	$(PY) -m py_compile deploy/public-hosting/instancectl.py
	bash -n launch-local.sh deploy-public.sh launch-rhobuilder-public.sh deploy/public-hosting/run-control-plane.sh deploy/public-hosting/install.sh deploy/public-hosting/scripts/check-artifacts.sh deploy/hosting/run.sh

public-host-artifacts-check:
	bash deploy/public-hosting/scripts/check-artifacts.sh

public-host-smoke:
	$(PY) tools/public_host_smoke.py

public-host-smoke-browser:
	$(PY) tools/public_host_smoke.py --require-browser

public-host-ci: public-host-test public-host-artifacts-check state-check spec-check access-intent-check doc-claims-check

auth-check: state-check

spec-check:
	$(PY) tools/check_spec_coverage.py

spec-render:
	$(PY) tools/check_spec_coverage.py --render --write

security-change-check:
	$(PY) tools/check_security_change.py --working-tree

security-check: spec-check security-change-check

key-boundary-smoke:
	$(PY) tools/key_boundary_smoke.py

security-real: public-host-smoke key-boundary-smoke

state-check:
	$(PY) tools/check_state_model.py
	$(PY) tools/auth_model.py
	node --test agents/deepseek/ui/test/wallet-session.test.mjs deploy/public-hosting/test/*.test.mjs

access-test: access-intent-check agent-rules-check network-access-check template-test public-host-test

sdk-signing-check:
	$(PY) tools/sdk_signing_test.py --check

sdk-signing-test:
	$(PY) tools/sdk_signing_test.py

docs:
	$(MDBOOK) build

docs-check: docs
	$(PY) tools/check_docs.py --book

doc-claims-check:
	$(PY) tools/check_doc_claims.py

dsh-check:
	$(PY) tools/launch_dsh.py --check

chain-probe:
	./target/debug/rhobuilder --json chain probe --network testnet

baseline-plan:
	./target/debug/rhobuilder --json baseline plan --network testnet

baseline-preflight:
	./target/debug/rhobuilder --json baseline preflight --network testnet

devnet-status:
	$(PY) tools/devnet.py status --json

# Explicit, manual qualification against a disposable patched node. Not part of `check`.
d1-node-test:
	$(PY) tools/d1_node_test.py

design-check:
	$(CARGO) run -q -p rhobuilder-cli -- --json design check --path $(DESIGN)

design-refuse:
	@cargo run -q -p rhobuilder-cli -- design check \
		--path fixtures/designs/duplicate-escrow.json >/dev/null 2>&1 \
		&& { echo "expected refusal"; exit 1; } || echo "refused as expected"

registry-check:
	$(PY) tools/check_registry.py

registry-drift:
	$(CARGO) run -q -p rhobuilder-cli -- --json registry drift \
		--source-root $(SOURCE_ROOT) --strict

vendor-install-check:
	$(PY) tools/vendor_install.py --check

gates-check:
	$(PY) tools/gate_sync.py --check

package-check: docs
	$(PY) tools/package_release.py --check

scaffold-e2e:
	rm -rf /tmp/rhobuilder-e2e /tmp/rhobuilder-e2e-refused
	$(CARGO) run -q -p rhobuilder-cli -- new /tmp/rhobuilder-e2e \
		--design fixtures/designs/booking.json --template headless --apply --force
	$(MAKE) -C /tmp/rhobuilder-e2e check
	cd /tmp/rhobuilder-e2e && $(CARGO) check --workspace
	$(CARGO) run -q -p rhobuilder-cli -- --json formal check --project /tmp/rhobuilder-e2e
	@if $(CARGO) run -q -p rhobuilder-cli -- new /tmp/rhobuilder-e2e-refused \
		--design fixtures/designs/duplicate-escrow.json --template headless \
		--plan --force >/dev/null 2>&1; then \
		echo "scaffold-e2e: expected the duplicate design to be refused" >&2; exit 1; \
	else \
		echo "scaffold-e2e: duplicate design refused as expected"; \
	fi

rhoapp-axioms:
	$(PY) tools/check_rhoapp_axioms.py

stages-check:
	$(PY) tools/check_stages.py

evidence-check:
	$(PY) tools/check_evidence_records.py

formal-example-check:
	$(PY) tools/check_formal_example.py

formal-check:
	@if command -v lake >/dev/null 2>&1; then \
		cd formal/lean/RhoApp && lake build; \
	else \
		echo "formal-check: not_run (lake is not installed)" >&2; exit 2; \
	fi

clean:
	$(CARGO) clean
	rm -rf docs/book .dsh .dsh-home
