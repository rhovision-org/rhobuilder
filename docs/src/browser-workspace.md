# Hosting and the browser-local workspace

Status: proposal. This page records the target shape; it does not change the running
service by itself.

In this repository, “studio” means the in-repo DSH UI under `agents/deepseek/ui`; it is
not the separate `rhovision-org/rhobuilder-studio` repository.

“The app” below is the DSH studio shell. The browser-local workspace is its design/files
surface, not a separate wallet or deploy product. The current shell has a CLI-backed
wallet card and deploy plan/execute flow; those are outside the browser-local workspace.

## Why

`build.rholo.org` currently serves the documentation book from GitHub Pages. The
rhobuilder application is a DeepSeek Harness (DSH) studio, not a static site, so Pages
cannot serve it. The application's supported server shape is one user, one process, one
key behind a TLS proxy ([Hosting on a server](hosting.md)).

The REV login page is not wanted at the apex. It was one front door for per-REV tenants,
not part of the builder itself. Removing it should not remove the builder's hosting path,
and it should not replace the application with the docs book.

The workspace should feel like a local install: the user can open, save and exchange
designs from their own machine, without a server-side tenant or a REV login.

## Target shape

1. Serve the application from rhobot-2 at `build.rholo.org` through nginx or Caddy, not
   from GitHub Pages.
2. Run one hosted DSH process per user, with an explicit `DSH_HOME`, workspace and
   loopback bind; the proxy terminates TLS ([Hosting on a server](hosting.md)).
3. Make the design workspace browser-local and design-only:
   - open and save `design.json` through the File System Access API where available;
   - provide `design.json` download and upload as the portable fallback;
   - treat the server workspace as scratch space, not the system of record;
   - add no wallet or deploy UI to this workspace; those stay CLI-side.
4. Use the DSH launch-token URL and signed cookie as the session credential. Add Basic
   Auth, OIDC or a VPN/IP allowlist in front when the host is public.
5. Retire the REV login page from the apex. If per-REV tenant onboarding is still wanted,
   run it separately (for example on `login.build.rholo.org` or `*.build.rholo.org`) and
   document it; do not put it at the apex.

## Design-only option

Offer a design-only profile in the application:

- show the design composer, templates, validation, saved designs, export/import and docs;
- hide the wallet, faucet, deploy and network-readiness panels;
- use the CLI only for design validation and scaffolding, not wallet or deploy;
- make provider/chat optional: AI design help when configured, a manual editor otherwise.

This is a UI profile, not a separate application. It is separate from the existing
Vibe/SysDev/End-to-end modes, which describe build depth. It must be explicit and
persistent, and it is the common core for the native wrappers below.

## Why this shape

- It matches DSH's one-owner-per-process model. A shared process would share the provider
  key, sessions and workspace.
- It keeps the UX local-like: designs are files the user can open, save and export, not
  records trapped in a server workspace.
- It removes the REV login from the path without pretending the builder is browser-only.
- It lets the apex serve the application while the book stays available at `/docs`.

## Native apps

The design-only profile is the right first native target. The full builder remains
server-side: it needs Node 24, the Rust CLI, and for some modes Lean, Docker and a devnet.

| Target | First shape | Feasibility | Main limits |
|---|---|---|---|
| Windows | Tauri or Electron wrapper around the local DSH/CLI, design-only profile | Good | Bundle size, code signing, updater, keychain |
| macOS | Tauri or Electron wrapper, notarized, design-only profile | Good | Notarization, sandboxing, keychain |
| Android | PWA or Capacitor thin client to a hosted studio; local design editor | Thin client good; local full builder not realistic | Node/Rust/Lean/Docker, background limits, file access, key security, store policy |

A desktop wrapper can bundle the CLI and DSH and keep the design-only workspace. Android
should start as a thin client. Do not promise the full builder on mobile.

## Limitations

1. **The builder is not browser-only.** Validation, scaffolding, Lean, Docker, devnet,
   wallet CLI and DSH sessions still run on the server. A browser-local workspace changes
   where designs live, not where the builder runs.
2. **Provider key and sessions remain server-side** in each DSH process. A public
   no-login instance would expose them. Use a proxy gate or VPN, or make the backend
   stateless (per-request key, temporary workspace, rate limits) as a separate change.
3. **File System Access API is Chromium-only.** Firefox and Safari get download and upload
   only. Browser storage can be cleared, so users must export designs they care about.
4. **Wallet and deploy are outside the browser-local workspace.** The current DSH studio
   shell has a CLI-backed wallet card (create/import/unlock/export, balance, faucet) and a
   deploy plan/execute flow; the injected browser wallet is read-only, and signing stays
   with the CLI. The design-only workspace adds neither. Do not put a real-value key on a
   shared host without a gate.
5. **No multi-user isolation without one process per user.** A shared login does not
   isolate users. One DSH process per user does. A single apex studio serves one owner.
6. **No login is not no access control.** A public host still needs a proxy gate, or rate
   limits and CAPTCHA for a stateless backend. “No REV login” does not mean “open to the
   internet”.
7. **This proposal does not change DNS, nginx, systemd, the broker, the UI or the Pages
   workflow.** Those are follow-up changes after review.
8. **Native wrappers are not a port of the builder.** A desktop wrapper can bundle the CLI
   and DSH; Android cannot run the full Node/Rust/Lean/Docker stack. Full modes still need
   a server.
9. **Android's full builder is not a first-release target.** The first Android shape is a
   thin client or a local design editor, not the full builder.
10. **Design-only still needs validation.** The CLI validates `design.json` unless
    validation is ported to JavaScript. The profile is not a fully standalone builder.

## Staged plan

1. Stage one hosted studio on rhobot-2 (dedicated user and workspace, spare port); verify
   the launch URL and cookie, the UI, design save and load, the existing CLI-backed
   wallet/deploy panels and `/docs`.
2. Add the design-only profile and design download/upload, with tests.
3. Choose the proxy gate (Basic Auth, OIDC, or VPN/IP allowlist) and the docs location.
4. Cut the apex from Pages to rhobot-2; remove the Pages custom domain; keep the book at
   `/docs` or a separate docs host.
5. Add native wrappers: desktop (Tauri or Electron) first, then an Android thin client.
6. If public no-login is required, scope the stateless backend separately.

## Non-goals

- Restoring the REV login page or broker at the apex.
- Serving the application from GitHub Pages.
- Sharing one DSH process among users.
- A fully offline or PWA builder.
- Replacing the CLI-owned wallet or deploy signing.
- Adding a wallet or deploy UI to the browser-local workspace.
- A full native builder on Android in the first release.
- A design-only profile that removes CLI validation.

## Open questions

- One studio for the owner, or one per user?
- Public gate: Basic Auth, OIDC, or VPN/IP allowlist?
- Book at `/docs`, `docs.build.rholo.org`, or keep Pages as a mirror?
- Export format: `design.json` only, or a whole-workspace archive?
- Desktop wrapper: Tauri or Electron?
- Android: PWA/Capacitor thin client or a local design editor?
- Should design-only be the default on native apps?
