# Feedback inbox in the public control plane change record

Change ID: SEC-2026-12-23-FEEDBACK-INBOX
Risk class: Boundary-adjacent (proposed): two unauthenticated routes and an admin inbox in the public control plane, replacing the separate email relay from SEC-2026-12-22-FEEDBACK-FORM
KS invariants: KS-1, KS-2, KS-3, KS-4, KS-5, KS-6, KS-7 unchanged; no provider key, wallet secret or session cookie is read by the feedback routes, and the SMTP login the relay needed no longer exists
Assets and trust boundaries: sender name, email and message in the account database (`feedback` table, 0600 file); the control-plane process, which now parses anonymous input; the existing admin session, Origin and config-derived admin checks
Data flow: the static form fetches a signed challenge from `/feedback-api/challenge` and posts to `/feedback-api/send` without credentials; the control plane reads a bounded body, checks the fields, verifies the proof once and inserts one row; `/admin` and `/rhobuilder/api/admin/feedback*` show, mark and delete rows for admins only, with all text escaped under the existing script-free CSP; an admin who signs in with unread messages lands on `/admin/new-feedback` first
Alternatives considered: the email relay (rejected: needs a mailbox login on a public host, common hosting providers block outgoing SMTP ports, and failed delivery loses messages silently); a self-hosted mail server (rejected: same port block, plus DNS, reputation, patching and abuse work); a third-party form service (rejected: message data leaves rhovision); a separate loopback service with its own database (rejected: another unit, user and nginx route to operate, and admins would still need it joined to `/admin`)
Decision changed: SEC-2026-12-22-FEEDBACK-FORM rejected a control-plane route because it puts anonymous input in the OAuth process. That exposure is accepted here and limited to a 64 KiB urlencoded or JSON body, two exact routes, asynchronous key derivation and one parameterised insert
Rollout flag: none; the table is created on start and no configuration or nginx change is needed
Evidence: `npm --prefix deploy/public-hosting test` (`feedback.test.mjs`: replay, forged and expired proofs, limits, escaping, non-admin and missing-Origin refusal, sign-in notice), `make state-check`, `make access-intent-check`, `make spec-check`
Rollback: revert the change; the form then offers a pre-filled email. The `feedback` table can be left unused or dropped
Residual risk: proof of work raises the cost of spam but does not prove a human; the hourly total can be exhausted to block feedback for up to an hour, and a patient sender can fill the 2,000-message inbox until an admin deletes messages. Limits are in memory and reset on restart. Sender addresses are unverified. Personal data stays until an admin deletes it. Wildcard CORS on the two public routes is intentional because local studios have loopback origins and no credentials are used
Owners and roles: change sponsor: Jim Whitescarver; implementation owner, security reviewer and release approver: pending assignment
Security approval: pending PR review
Release approval: pending merge approval
Review date: 2027-01-23
Expiry: 2027-03-31
