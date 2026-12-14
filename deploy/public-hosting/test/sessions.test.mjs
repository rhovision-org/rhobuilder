import assert from "node:assert/strict";
import { statSync } from "node:fs";
import test from "node:test";

import {
  addUser,
  allocatePort,
  emptyRegistry,
  findIdentity,
  saveRegistry,
  loadRegistry,
} from "../src/registry.mjs";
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

test("registry matches provisioned identities, binds subjects and allocates ports", () => {
  const registry = emptyRegistry();
  const base = {
    provider: "github",
    displayName: "Alice",
    home: "/home/alice",
    workspace: "/home/alice/rhobuilder-workspace",
    stateDir: "/var/lib/rhobuilder-public/users/alice",
    enabled: true,
  };
  addUser(registry, { ...base, id: "alice", email: "Alice@Example.com", port: 32000 });
  assert.equal(allocatePort(registry, [32000, 32001]), 32001);
  assert.throws(
    () => addUser(registry, { ...base, id: "alice", email: "a@example.com", port: 32002 }),
    /already exists/,
  );
  assert.throws(
    () => addUser(registry, { ...base, id: "alice2", email: "alice@example.com", port: 32002 }),
    /already registered/,
  );

  const first = findIdentity(registry, {
    provider: "github",
    subject: "gh-1",
    email: "alice@example.com",
    emailVerified: true,
  });
  assert.equal(first.user?.id, "alice");
  assert.equal(first.bindSubject, true);
  registry.users.alice.subject = "gh-1";

  assert.equal(
    findIdentity(registry, {
      provider: "github",
      subject: "gh-1",
      email: "alice@example.com",
      emailVerified: true,
    }).user?.id,
    "alice",
  );
  assert.equal(
    findIdentity(registry, {
      provider: "github",
      subject: "gh-other",
      email: "alice@example.com",
      emailVerified: true,
    }).user,
    null,
    "a different subject cannot reuse the bound email",
  );
  assert.equal(
    findIdentity(registry, {
      provider: "github",
      subject: "gh-1",
      email: "alice@example.com",
      emailVerified: false,
    }).reason,
    "email_not_verified",
  );
  assert.equal(
    findIdentity(registry, {
      provider: "github",
      subject: "gh-1",
      email: "alice@example.com",
      emailVerified: true,
      allowedDomains: ["allowed.example"],
    }).reason,
    "domain_not_allowed",
  );
});

// @state:SM-STORE-001
test("registry saves atomically with mode 0600 and round-trips", () => {
  const directory = `${process.env.TMPDIR || "/tmp"}/registry-test-${process.pid}`;
  const file = `${directory}/users.json`;
  const registry = emptyRegistry();
  addUser(registry, {
    id: "alice",
    email: "alice@example.com",
    provider: "github",
    port: 32000,
    home: "/home/alice",
    workspace: "/home/alice/workspace",
    stateDir: "/var/lib/users/alice",
  });
  saveRegistry(file, registry);
  const loaded = loadRegistry(file);
  assert.equal(loaded.users.alice.email, "alice@example.com");
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("cookie helpers serialize and refuse malformed input", () => {
  const value = serializeCookie("a", "x y", { maxAge: 10, secure: true });
  assert.match(value, /^a=x%20y; Path=\/; Max-Age=10; HttpOnly; SameSite=Lax; Secure$/);
  assert.deepEqual(parseCookies("a=1; b=2; a=3"), { a: "1", b: "2" });
});
