# Specification audit

This is the adversarial specification-against-code audit for the repository. It treats
normative documentation, machine contracts, schemas, formal models, templates, launchers
and deployment units as specifications, and checks what each one actually requires against
the code and the evidence that executes.

## Method

1. Inventory every governing document and code surface, and classify each tracked file in
   `spec/sources.json` as a specification, code surface or explicit exclusion.
2. Extract surfaces from source rather than trusting declarations: studio host routes,
   CLI command paths, plugin and MCP tools, client wallet endpoints, template exports and
   public-host routes.
3. Trace each normative claim to code owners and executable evidence. A claim with no
   falsifier is recorded as an owned gap, not marked implemented.
4. Exercise adversarial cases at the real boundary: symlinks, stale identity epochs,
   reordered and repeated auth commands, undeclared routes and commands, secret-file modes,
   and command-order deployment checks.
5. Generate [`Specification coverage`](spec-coverage.md) from the ledgers. The page is an
   observation, never an authority.

The machine entry point is `make spec-check`, which runs
`tools/check_spec_coverage.py` and the existing state, auth, access and documentation
checks.

## Findings

| ID | Severity | Finding | Disposition |
|---|---|---|---|
| SA-1 | High | Skill roots used lexical containment only and allowed a symlink escape contrary to the studio contract. | **Fixed.** Skill and shared roots now resolve each component, reject symlinks and verify containment before writing; a symlinked token/skills test covers both escapes. |
| SA-2 | High | `tools/auth_model.py` documented seven predicates but asserted only allowed observations; identity/revocation branches were dead and named traces were missing. | **Fixed.** The model now asserts all seven predicates, rejects dead identity branches, includes live-WebSocket disable, expiry/thrown-admission and stale-reauth traces, and enumerates 3,615 bounded sequences. |
| SA-3 | High | Surface extraction covered only wallet/network studio routes and skipped CLI symmetry, so AC62 was false. | **Fixed.** Extraction now covers all 40 studio host routes and all 42 CLI command paths, fails closed on unknown syntax, and the intent renders every route and command. |
| SA-4 | High | Assurance tests proved linkage, not sensitivity; several checkers had no fixtures and skipped/missing results were not distinguished. | **Fixed.** Access-intent, state-model, auth-model, registry, package, stage, formal and coverage checkers now have violating and near-miss fixtures; coverage reports gaps separately. |
| SA-5 | Medium-High | Chain safety properties were prose-only and not bound to executable protocol clauses. | **Fixed.** Genesis, mainnet and faucet claims are bound; local fault-injection tests cover provisional finality, cross-domain cached entries and unknown-status retry, and the SDK gate requires named cache/genesis tests. |
| SA-6 | Medium | Gate rules had Python and Rust homes, `stages.toml` duplicated Rust stages, and `registry/schema.json` was neither strict nor the actual validator. | **Fixed.** Python and Rust obligation gates consume shared golden vectors; `stages-check` compares both TOMLs to the Rust table; `check_registry.py` validates the committed registry against a strict schema. |
| SA-7 | Medium | The RhoApp axiom audit and the bookable-service formal example were not executed by CI. | **Fixed.** `make rhoapp-axioms` and `make formal-example-check` run in the Lean CI job and have fixture tests. |
| SA-8 | Medium | Local and CI gate sets diverged; some gates existed only in a workflow. | **Partially closed.** `spec-check` is now part of `make public-host-ci` and the check catalog maps local targets to CI jobs; full shared-plan execution remains a later phase. |
| SA-9 | Low | Prose said seven plugin tools (eight exist), omitted `/wallet/import-incoming`, and described optional prerequisites as `not_run` while the launcher emitted `setup`. | **Fixed.** Counts and route table are corrected; missing/unavailable Lean, lake, Docker and devnet now report the first-class `not_run` status while remaining warnings. |
| SA-10 | Medium | Placeholder pins and committed evidence could be read as verified facts. | **Fixed.** Placeholder-pin primitives are forced to `unverified`; evidence records carry `authority: historical-record`, are classified as evidence, and `evidence-check` fails if they or the docs claim live authority. |

## Improvement plan

### Landed in this audit baseline

- Classify every tracked file in `spec/sources.json`; add interface and protocol ledgers
  with stable norm markers, owners, tests and owned gaps.
- Add `tools/check_spec_coverage.py`, its generated coverage page and checker fixtures.
- Make access extraction complete for studio routes and CLI commands, with fail-closed
  parsing of clap subcommands.
- Harden skill-root containment and implement the auth model's named safety predicates.
- Correct stale route/tool/status documentation.

### Follow-up waves

All claims in the coverage ledger are now bound; the continuing work is to deepen the
extractors and unify execution:

1. Add source adapters for configuration keys, process/file/network sinks and public-host
   modules beyond declared routes.
2. Make every CI job consume the same generated gate plan as local commands, with explicit
   `pass/fail/not_run/error` results.
3. Continue risk-ordered adversarial reviews of authority/filesystem, signing/deployment,
   hosting lifecycle, configuration/installation and interfaces.

Every new gap must name an owner and review date. A gap that is not reviewed is not
"mitigated".
