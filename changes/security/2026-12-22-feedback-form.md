# Feedback form and mail relay change record

Superseded in part by SEC-2026-12-23-FEEDBACK-INBOX: the mail relay was never installed and is removed; the form and its studio link remain.

Change ID: SEC-2026-12-22-FEEDBACK-FORM
Risk class: New unauthenticated public endpoint and a studio client link (no change to studio authentication, keys, wallets or instance isolation)
KS invariants: KS-1, KS-2, KS-3, KS-4, KS-5, KS-6, KS-7 unchanged; no provider key, wallet secret or session cookie is read or sent by the form or the relay
Assets and trust boundaries: sender name, email and message; the SMTP login in `/etc/rhobuilder/feedback-msmtprc` (0600, owned by the service user); a separate loopback service and Unix user, outside the control plane
Data flow: the studio links DSH's Preview Notice to the static `/docs/feedback.html`; that page fetches a challenge from and posts to the relay without credentials; the relay verifies the proof and passes one plain-text mail over stdin to a fixed command with an operator-set recipient
Also in this change: rhobuilder dialogs ignore Tab and Escape while DSH has marked the app inert, so its modal on top stays usable by keyboard
Alternatives considered: third-party form services (rejected: message data leaves rhovision and most use Google or hCaptcha); a route in the control plane (rejected: puts anonymous input in the OAuth process); a client-only captcha (rejected: not enforceable)
Rollout flag: none; the relay is opt-in to install, and without it the form reports an error and offers a pre-filled email
Evidence: `make feedback-test`, `make ui-test`, `make docs-check`, and a manual Chrome run of the form and the Preview Notice on DSH 0.2.2-rc.5 with a stand-in mail command; real SMTP delivery is not yet verified
Rollback: stop and disable `rhobuilder-feedback`, remove the nginx location, and revert the client link and page; no stored data to migrate
Residual risk: proof of work raises the cost of spam but does not prove a human; per-address and total hourly limits bound volume, and the total limit can be exhausted to block feedback for up to an hour. Wildcard CORS is intentional because local studios have loopback origins and no credentials are used. The sender address is unverified
Owners and roles: change sponsor, implementation owner, security reviewer and release approver: pending assignment
Security approval: pending PR review
Release approval: pending merge approval
Review date: 2027-01-22
Expiry: 2027-03-31
