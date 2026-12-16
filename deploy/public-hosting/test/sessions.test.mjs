import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createAccountStore } from "../src/accounts.mjs";
import {
  SESSION_COOKIE,
  createSessionStore,
  createStateCookie,
  parseCookies,
  serializeCookie,
  verifySigned,
} from "../src/sessions.mjs";

const SECRET = "s".repeat(48);

test("session cookies are signed, HttpOnly, SameSite=Lax and expire", () => {
  let clock = 1000;
  const store = createSessionStore({
    secret: SECRET,
    ttlMs: 60_000,
    now: () => clock,
    idFactory: () => "session-1",
  });
  const session = store.create("alice");
  const cookie = store.cookie(session, { secure: true });
  assert.match(cookie, /^rb_public_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Secure/);
  const value = parseCookies(cookie)[SESSION_COOKIE];
  const req = { headers: { cookie: `${SESSION_COOKIE}=${value}` } };
  assert.equal(store.read(req)?.userId, "alice");
  assert.equal(verifySigned(value, SECRET), "session-1");
  assert.equal(verifySigned(`${value}x`, SECRET), null);

  clock += 60_001;
  assert.equal(store.read(req), null);
  assert.equal(store.count(), 0);
});

// @state:SM-SESS-001
test("logout destroys the session and tampered cookies are refused", () => {
  const store = createSessionStore({
    secret: SECRET,
    ttlMs: 60_000,
    now: () => 1000,
    idFactory: () => "session-2",
  });
  const session = store.create("bob");
  const cookie = parseCookies(store.cookie(session, { secure: false }))[SESSION_COOKIE];
  const req = { headers: { cookie: `${SESSION_COOKIE}=${cookie}` } };
  assert.equal(store.destroyRequest(req), true);
  assert.equal(store.read(req), null);

  const forged = { headers: { cookie: `${SESSION_COOKIE}=session-2.bad` } };
  assert.equal(store.read(forged), null);
});

test("OAuth state cookie is signed, scoped and expires", () => {
  let clock = 1000;
  const state = createStateCookie({ secret: SECRET, now: () => clock, ttlMs: 1000 });
  const cookie = state.issue("github:abc", { secure: true });
  assert.match(cookie, /Path=\/oauth/);
  assert.match(cookie, /HttpOnly/);
  const req = { headers: { cookie: cookie.split(";")[0] } };
  assert.equal(state.read(req), "github:abc");
  assert.equal(
    state.read({ headers: { cookie: `${cookie.split(";")[0]}x` } }),
    null,
  );
  clock += 1001;
  assert.equal(state.read(req), null);
});

test("accounts admit verified identities, bind subjects and allocate ports", () => {
  const store = createAccountStore();
  const portRange = [32000, 32002];
  const identity = {
    provider: "github",
    subject: "gh-1",
    email: "Alice@Example.com",
    displayName: "Alice",
  };
  const first = store.admit(identity, { portRange });
  assert.equal(first.created, true);
  assert.equal(first.account.email, "alice@example.com");
  assert.equal(first.account.subject, "gh-1");
  assert.equal(first.account.port, 32000);
  assert.equal(first.account.status, "active");

  const again = store.admit({ ...identity, email: "alice+new@example.com" }, { portRange });
  assert.equal(again.created, false);
  assert.equal(again.account.id, first.account.id, "subject is the identity anchor across email changes");

  const second = store.admit(
    { provider: "google", subject: "g-1", email: "bob@example.com" },
    { portRange },
  );
  assert.equal(second.created, true);
  assert.equal(second.account.port, 32001);
  assert.notEqual(second.account.id, first.account.id);

  const conflict = store.admit(
    { provider: "github", subject: "gh-other", email: "alice+new@example.com" },
    { portRange },
  );
  assert.equal(conflict.account, null);
  assert.equal(conflict.reason, "identity_conflict");

  store.setStatus(first.account.id, "disabled");
  const disabled = store.admit(identity, { portRange });
  assert.equal(disabled.account, null);
  assert.equal(disabled.reason, "account_disabled");
  store.close();
});

test("legacy unbound accounts bind their subject on first login", () => {
  const store = createAccountStore();
  const imported = store.importLegacy({
    id: "alice",
    email: "alice@example.com",
    provider: "github",
    port: 32100,
  });
  assert.equal(imported.imported, true);
  const admitted = store.admit(
    { provider: "github", subject: "gh-alice", email: "alice@example.com" },
    { portRange: [32000, 32001] },
  );
  assert.equal(admitted.created, false);
  assert.equal(admitted.account.id, "alice");
  assert.equal(admitted.account.subject, "gh-alice");
  store.close();
});

// @state:SM-STORE-001
test("the account database is private and sessions survive a reopen", () => {
  const directory = mkdtempSync(join(tmpdir(), "rhobuilder-accounts-test-"));
  const file = join(directory, "accounts.sqlite3");
  const first = createAccountStore({ file });
  const admitted = first.admit(
    { provider: "github", subject: "gh-1", email: "alice@example.com" },
    { portRange: [32000, 32001] },
  );
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const sessions = createSessionStore({
    secret: SECRET,
    ttlMs: 60_000,
    now: () => 1000,
    idFactory: () => "persisted-session",
    db: first.db,
  });
  const session = sessions.create(admitted.account.id, admitted.account.epoch);
  const cookie = parseCookies(sessions.cookie(session, { secure: false }))[SESSION_COOKIE];
  first.close();

  const reopened = createAccountStore({ file });
  const reopenedSessions = createSessionStore({
    secret: SECRET,
    ttlMs: 60_000,
    now: () => 1000,
    db: reopened.db,
  });
  const req = { headers: { cookie: `${SESSION_COOKIE}=${cookie}` } };
  assert.equal(reopenedSessions.read(req)?.userId, admitted.account.id);
  assert.equal(reopenedSessions.destroyRequest(req), true);
  assert.equal(reopenedSessions.read(req), null);
  reopened.close();
});

test("cookie helpers serialize and refuse malformed input", () => {
  const value = serializeCookie("a", "x y", { maxAge: 10, secure: true });
  assert.match(value, /^a=x%20y; Path=\/; Max-Age=10; HttpOnly; SameSite=Lax; Secure$/);
  assert.deepEqual(parseCookies("a=1; b=2; a=3"), { a: "1", b: "2" });
});
