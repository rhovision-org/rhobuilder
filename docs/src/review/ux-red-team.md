# UX red-team review

This review covers the studio's user experience and workflows, not the security model. It
was requested after the studio reported **End-to-end locked** whenever the local devnet was
not running, even though the devnet is a disposable service that can be started mid-session.
The review also examined the three work modes' discoverability, the Studio information
architecture, and the dead ends in the design → scaffold → deploy loop.

Environment: local checkout, Node 24.23.0, DSH 0.2.2-rc.5, a stopped `devnet-bootstrap`
container whose `/genesis` bind mount pointed at an emptied `/tmp` directory. Method:
read-only code tracing, unit/host tests, and a live studio on `127.0.0.1`.

Disposition vocabulary: **Fixed** (code and tests changed), **Mitigated** (the dead end is
removed but a follow-up remains), **Accepted** (deliberate), **Open** (not reproduced or not
addressed).

## Findings

| ID | Severity | Finding | Impact | Disposition |
|---|---|---|---|---|
| C1 | Critical | Three different “current modes”: the sidebar showed the requested locked mode, Studio silently selected Vibe, and Readiness marked runtime checks “optional” against a hardcoded Vibe. | A first-time user could not tell which mode a session would use. | **Fixed**: modes are always selectable; the requested mode is the single source of truth across sidebar, Studio and readiness. |
| C2 | Critical | A stopped, missing or broken devnet was a dead end. `devnet.py` could only `docker start`; a missing container gave prose with no command; a deleted `/tmp` genesis mount made the existing container unstartable. | SysDev/End-to-end could not be used even though the devnet is trivial to recreate. | **Fixed**: `devnet.py up` detects the `/genesis` mount, recreates containers from RNodeRust with explicit consent, keeps volumes, and is reachable from the mode card and the mode instructions. |
| C3 | Critical* | Provider connect may leave the model catalog empty, leaving the composer gate with no next step. | Possible first-run dead end. | **Fixed by the dead-end audit**: the launch modal was really gated by a configured-but-locked wallet, and the provider form did not write the pi-ai `api`/`models` or the DeepSeek key ref. See D1/D4 in [User-facing dead-end audit](dead-end-audit.md). A live launch had logged `model listing … loaded 2 model(s)`; the clean-home check for other providers is now covered by the provider-op tests. |
| H1 | High | Changing the Mode dropdown committed family/profile/skills immediately, while “Start session” lived in another card and created a blank session after the first turn. | Mid-session mode changes bypassed the promised Rebranch continuity flow. | **Fixed**: the primary Start/Rebranch action is in the mode card; an active session routes mode changes through Rebranch. |
| H2 | High | One concept had four names (Mode / Agent family / Profile / skill pack), and Mode, family and profile could silently diverge. | Users could not tell which setting won. | **Fixed**: “Skill pack” is the UI term; family and pack live under **Advanced**, a divergence line names the mode defaults, and **Reset to mode defaults** is offered. |
| H3 | High | The primary action (“Start session”) was buried in the Agent family card; the Mode card had no action. | The first choice had no obvious “go”. | **Fixed**: Start/Rebranch is in the mode card. |
| H4 | High | A saved design had no “Plan scaffold” continuation; scaffold planning only worked for fixtures. | The design loop required a terminal/chat round-trip. | **Fixed**: the saved state offers **Plan scaffold (no writes)** against the saved path with containment checks. |
| H5 | High | Readiness marked Lean/Docker/devnet “optional” based on the launcher's hardcoded Vibe, contradicting the mode the user chose. | Contradictory guidance. | **Fixed**: readiness uses the selected mode and labels absent checks `not_run`/warning, never “optional”. |
| M1 | Medium | Docs buttons always opened `/docs`, not the relevant page. | Answers were two or three clicks away. | **Mitigated**: the mode card deep-links to `modes.html`; other contextual links remain a follow-up. |
| M2 | Medium | The CLI handoff claimed “copyable commands” but had no copy buttons. | Manual re-typing of long commands. | **Fixed**: every `CliHandoff` block has a Copy button. |
| M3 | Medium | `ProfileError`/`NoEndpoint` were mapped to the identity-mismatch CLI hint. | Misleading error prose. | **Fixed**: distinct `profile_error` and `no_endpoint` statuses and hints. |
| M4 | Medium | The Devnet card printed `networkId: testnet` and a badge of `allowed`. | The local/disposable distinction disappeared. | **Fixed**: the devnet card shows `local` and hides the network id; the sidebar prefers the devnet status. |
| M5 | Medium | The setup gate's catalog-error copy pointed to Settings → Models, which the app elsewhere calls DSH chrome. | Contradictory recovery path. | **Fixed**: the copy points to Studio → Providers. |
| M6 | Medium | The headless key warning said “the studio will ask”. | Wrong for headless runs, which cannot open the dialog. | **Fixed**: headless copy names `--api-key-env`/export. |
| M7 | Medium | An unlock hint was rendered in the success notice colour. | A fix looked like a success. | **Fixed**: hints are part of the error detail. |
| L1 | Low | Dashboard Re-check did not refresh the sidebar status. | Stale “Setup required” beside a fixed prerequisite. | **Fixed**: Re-check refreshes the shared sidebar store. |
| L2 | Low | Exit code 2/5 are overloaded. | Scripts must use the JSON status. | **Accepted**: documented; exit codes stay compatible. |
| L3 | Low | Copy labels were inconsistent; always-included skills were omitted from counts. | Small comprehension cost. | **Mitigated**: the skill count names the build/mode procedures; labels remain Copy/Copy command. |
| L4 | Low | Re-check was only shown on a locked mode card. | No refresh after a prerequisite changes for an available mode. | **Fixed**: Re-check is always in the mode card. |
| L5 | Low | Start session did not carry the Studio model/permission. | The first turn used provider defaults. | **Fixed**: the selected model/effort and permission are applied before the first prompt. |

\* C3 is severity Critical only if the clean-home run reproduces an empty model catalog.

## Journeys that worked

- Readiness is actionable and honest: Re-check, Show fix, Copy, provider setup, and
  `not_run` never rendered as a pass.
- A refused design writes nothing; an existing `design.json` requires explicit overwrite.
- The status vocabulary (`Scaffold`, `Implemented`, `Tested`, `Proved model`, `Owed`,
  `Not run`, `Refused`) is consistent across UI, CLI and docs.
- Provider setup keeps the key in the credential store and never returns it.
- The docs route blocks traversal and has a clear `make docs` fallback.
- Rebranch itself is sound; the defect was that the old Mode control bypassed it.

## Follow-ups

- Run the C3 clean-home provider check and record the result here.
- Add contextual deep links to the remaining Docs buttons (readiness, composer,
  troubleshooting).
- Wire the devnet bring-up action into the readiness card, not only the mode card.
- Consider a one-click “Start devnet” confirmation for users who never open the chat.

## Acceptance mapping

The normative criteria are AC30–AC40 in [Studio contract](../studio-spec.md): one selected
mode, no mode lock, devnet bring-up, Rebranch routing, saved-design scaffold, consistent
skill-pack naming, and this report being published and linked.
