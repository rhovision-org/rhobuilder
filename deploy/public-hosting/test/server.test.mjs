import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";

import { createAccountStore } from "../src/accounts.mjs";
import {
  HOST,
  ORIGIN,
  cookiePair,
  login,
  request,
  sessionCookieFor,
  setCookieHeader,
  startControlPlane,
  startFakeDsh,
  startMockIdp,
  tempUser,
} from "./support.mjs";

async function environment(configOverrides = {}) {
  const idp = await startMockIdp();
  const dshAlice = await startFakeDsh("alice");
  const dshBob = await startFakeDsh("bob");
  const alice = tempUser("alice", dshAlice.port, { provider: "github" });
  const bob = tempUser("bob", dshBob.port, {
    provider: "google",
    email: "bob@example.com",
  });
  const control = await startControlPlane({
    users: [alice, bob],
    dsh: { alice: dshAlice, bob: dshBob },
    idp,
    configOverrides,
  });
  return {
    idp,
    dshAlice,
    dshBob,
    alice,
    bob,
    control,
    async close() {
      await control.close();
      await dshAlice.close();
      await dshBob.close();
      await idp.close();
    },
  };
}

test("an unauthenticated browser is redirected to login; API requests get 401", async () => {
  const env = await environment();
  try {
    const page = await request(env.control.port, "/", {
      headers: { accept: "text/html" },
    });
    assert.equal(page.status, 302);
    assert.equal(page.headers.location, "/login?next=%2F");
    const api = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { accept: "application/json" },
    });
    assert.equal(api.status, 401);
    assert.equal(api.json.code, "signed-out");
    assert.equal(api.json.signIn, "oauth");
    const loginPage = await request(env.control.port, "/login");
    assert.equal(loginPage.status, 200);
    assert.match(loginPage.body, /Sign in with GitHub/);
    assert.match(loginPage.body, /Sign in with Google/);
    assert.match(loginPage.headers["content-security-policy"], /default-src 'none'/);
  } finally {
    await env.close();
  }
});

// @access:T-HOST-1
// @access:I-HOST-2
// @state:SM-OAUTH-002
test("OAuth login binds the subject, issues a session and proxies only that user's instance", async () => {
  const env = await environment();
  try {
    const alice = await sessionCookieFor(env.control, env.idp, env.alice, "github");
    assert.equal(alice.callback.headers.location, "/starting?next=%2F");
    const startUrl = new URL(alice.start.headers.location);
    assert.equal(startUrl.searchParams.get("client_id"), "github-client");
    assert.equal(startUrl.searchParams.get("response_type"), "code");
    assert.equal(startUrl.searchParams.get("code_challenge_method"), "S256");
    assert.ok(startUrl.searchParams.get("code_challenge"));
    assert.equal(startUrl.searchParams.get("state"), alice.state);
    const sessionHeader = setCookieHeader(alice.callback.headers["set-cookie"], "rb_public_session");
    assert.match(sessionHeader, /HttpOnly/);
    assert.match(sessionHeader, /SameSite=Lax/);
    assert.equal(
      env.control.accountStore.getBySubject("github", "github-subject-alice")?.id,
      "alice",
    );

    const health = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: alice.cookie, accept: "application/json" },
    });
    assert.equal(health.status, 200);
    assert.equal(health.json.upstream, "alice");
    assert.doesNotMatch(JSON.stringify(health.headers["set-cookie"] || ""), /dsh-auth-/);

    const echo = await request(env.control.port, "/echo", {
      method: "POST",
      headers: { cookie: alice.cookie, origin: ORIGIN, accept: "application/json" },
      body: { hello: "alice" },
    });
    assert.equal(echo.status, 200);
    assert.equal(echo.json.upstream, "alice");
    assert.equal(echo.json.host, HOST);
    assert.equal(echo.json.origin, ORIGIN);
    assert.equal(echo.json.cookiePresent, true);
    assert.equal(echo.json.sawPublicCookie, false, "the browser cookie is not forwarded");
    assert.equal(echo.json.body, JSON.stringify({ hello: "alice" }));

    const bob = await sessionCookieFor(env.control, env.idp, env.bob, "google");
    const bobHealth = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: bob.cookie, accept: "application/json" },
    });
    assert.equal(bobHealth.json.upstream, "bob");
    const aliceAgain = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: alice.cookie, accept: "application/json" },
    });
    assert.equal(aliceAgain.json.upstream, "alice", "two sessions stay isolated");
  } finally {
    await env.close();
  }
});

// @access:T-HOST-2
// @state:SM-OAUTH-001
test("Host, Origin, OAuth state and verified identity admission are enforced", async () => {
  const env = await environment();
  try {
    const badHost = await request(env.control.port, "/healthz", { host: "evil.test" });
    assert.equal(badHost.status, 400);

    const alice = await sessionCookieFor(env.control, env.idp, env.alice, "github");
    const badOrigin = await request(env.control.port, "/echo", {
      method: "POST",
      headers: { cookie: alice.cookie, origin: "http://evil.test" },
      body: {},
    });
    assert.equal(badOrigin.status, 403);
    const noOrigin = await request(env.control.port, "/echo", {
      method: "POST",
      headers: { cookie: alice.cookie },
      body: {},
    });
    assert.equal(noOrigin.status, 403);

    const badState = await login(env.control, env.idp, "github", {
      cookieOverride: "rb_oauth_state=forged",
    });
    assert.equal(badState.callback.status, 302);
    assert.match(badState.callback.headers.location, /error=state/);
    assert.equal(
      cookiePair(badState.callback.headers["set-cookie"], "rb_public_session"),
      "",
    );

    env.idp.state.identity = {
      provider: "github",
      subject: "stranger",
      email: "stranger@example.com",
      emailVerified: true,
      displayName: "Stranger",
      login: "stranger",
    };
    const stranger = await login(env.control, env.idp, "github");
    assert.equal(stranger.callback.status, 302);
    assert.equal(stranger.callback.headers.location, "/starting?next=%2F");
    const strangerCookie = cookiePair(
      stranger.callback.headers["set-cookie"],
      "rb_public_session",
    );
    assert.ok(strangerCookie, "a verified new identity signs in without an invitation");
    const strangerAccount = env.control.accountStore.getBySubject("github", "stranger");
    assert.ok(strangerAccount);
    assert.equal(strangerAccount.email, "stranger@example.com");
    assert.equal(strangerAccount.status, "active");

    env.idp.state.identity = {
      provider: "github",
      subject: "different-subject",
      email: "alice@example.com",
      emailVerified: true,
      displayName: "Alice",
      login: "alice",
    };
    const rebound = await login(env.control, env.idp, "github");
    assert.match(rebound.callback.headers.location, /error=identity_conflict/);
    assert.equal(cookiePair(rebound.callback.headers["set-cookie"], "rb_public_session"), "");
  } finally {
    await env.close();
  }
});

// @access:T-HOST-3
test("the studio sign-out route clears the control-plane session; upstream 401 re-auths once", async () => {
  const env = await environment();
  try {
    const alice = await sessionCookieFor(env.control, env.idp, env.alice, "github");
    const first = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: alice.cookie, accept: "application/json" },
    });
    assert.equal(first.status, 200);
    const exchanges = env.dshAlice.state.tokenExchanges;

    env.dshAlice.state.revokeOnce = true;
    const retried = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: alice.cookie, accept: "application/json" },
    });
    assert.equal(retried.status, 200);
    assert.equal(retried.json.upstream, "alice");
    assert.equal(env.dshAlice.state.tokenExchanges, exchanges + 1);

    const signOut = await request(env.control.port, "/rhobuilder/api/session/sign-out", {
      method: "POST",
      headers: { cookie: alice.cookie, origin: ORIGIN, accept: "application/json" },
    });
    assert.equal(signOut.status, 200);
    assert.equal(signOut.json.signedOut, true);
    assert.match(signOut.headers["set-cookie"].join(";"), /rb_public_session=;/);
    const after = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: alice.cookie, accept: "application/json" },
    });
    assert.equal(after.status, 401);

    const crossSiteLogout = await request(env.control.port, "/logout", {
      method: "POST",
      headers: { origin: "http://evil.test" },
    });
    assert.equal(crossSiteLogout.status, 403);
  } finally {
    await env.close();
  }
});

// @state:SM-SESS-002
test("signing out the last session stops the user's instance; another session keeps it", async () => {
  const env = await environment();
  try {
    const first = await sessionCookieFor(env.control, env.idp, env.alice, "github");
    const second = await sessionCookieFor(env.control, env.idp, env.alice, "github");
    for (const session of [first, second]) {
      const health = await request(env.control.port, "/rhobuilder/api/health", {
        headers: { cookie: session.cookie, accept: "application/json" },
      });
      assert.equal(health.status, 200);
    }
    assert.equal(env.control.app.instances.state("alice").phase, "ready");

    const signOutFirst = await request(env.control.port, "/rhobuilder/api/session/sign-out", {
      method: "POST",
      headers: { cookie: first.cookie, origin: ORIGIN, accept: "application/json" },
    });
    assert.equal(signOutFirst.status, 200);
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(
      env.control.app.instances.state("alice")?.phase,
      "ready",
      "the remaining session keeps the instance and its wallet session alive",
    );

    const signOutSecond = await request(env.control.port, "/rhobuilder/api/session/sign-out", {
      method: "POST",
      headers: { cookie: second.cookie, origin: ORIGIN, accept: "application/json" },
    });
    assert.equal(signOutSecond.status, 200);
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (env.control.app.instances.state("alice") === null) break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(env.control.app.instances.state("alice"), null);
    assert.ok(env.control.controller.calls.some(([action, id]) => action === "stop" && id === "alice"));
  } finally {
    await env.close();
  }
});

// @state:SM-SESS-004
test("control-plane startup stops units left running by a previous process", async () => {
  const env = await environment();
  try {
    await env.control.app.reconcileStartup();
    const stopped = env.control.controller.calls
      .filter(([action]) => action === "stop")
      .map(([, id]) => id);
    assert.ok(stopped.includes("alice"));
    assert.ok(stopped.includes("bob"));
  } finally {
    await env.close();
  }
});

// @state:SM-SESS-003
test("an expired session is reconciled by stopping the instance with no remaining session", async () => {
  const env = await environment({ sessionTtlHours: 0.00001 });
  try {
    const alice = await sessionCookieFor(env.control, env.idp, env.alice, "github");
    const health = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: alice.cookie, accept: "application/json" },
    });
    assert.equal(health.status, 200);
    assert.equal(env.control.app.instances.state("alice")?.phase, "ready");
    await new Promise((resolve) => setTimeout(resolve, 50));
    await env.control.app.reconcilePresence();
    assert.equal(env.control.app.instances.state("alice"), null);
    assert.ok(
      env.control.controller.calls.some(([action, id]) => action === "stop" && id === "alice"),
    );
  } finally {
    await env.close();
  }
});

// @state:SM-IDENT-001
test("removing and re-adding a user id revokes old sessions and never reuses the old instance", async () => {
  const env = await environment();
  try {
    const old = await sessionCookieFor(env.control, env.idp, env.alice, "github");
    const first = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: old.cookie, accept: "application/json" },
    });
    assert.equal(first.status, 200);
    assert.equal(env.control.app.instances.state("alice")?.phase, "ready");
    const oldGeneration = env.control.app.instances.state("alice").generation;

    env.control.accountStore.remove("alice");
    const readded = env.control.accountStore.importLegacy({
      ...env.alice,
      email: "new-owner@example.com",
      subject: undefined,
      epoch: 2,
    });
    assert.equal(readded.imported, true);
    assert.ok(
      env.control.accountStore.get("alice").epoch > 1,
      "a re-added id gets a new identity epoch",
    );

    const stale = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: old.cookie, accept: "application/json" },
    });
    assert.equal(stale.status, 401);
    assert.equal(stale.json.code, "signed-out");

    const fresh = await sessionCookieFor(
      env.control,
      env.idp,
      {
        id: "alice",
        subject: "github-new-owner",
        email: "new-owner@example.com",
        displayName: "New Owner",
      },
      "github",
    );
    const health = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: fresh.cookie, accept: "application/json" },
    });
    assert.equal(health.status, 200);
    const record = env.control.app.instances.state("alice");
    assert.ok(record.generation > oldGeneration, "the old DSH cookie/instance was not reused");
    assert.equal(record.identityEpoch, env.control.accountStore.get("alice").epoch);
  } finally {
    await env.close();
  }
});

// @access:T-HOST-4
test("WebSocket upgrades require Origin and the session and are proxied to the user instance", async () => {
  const env = await environment();
  try {
    const alice = await sessionCookieFor(env.control, env.idp, env.alice, "github");
    const upgraded = await new Promise((resolve, reject) => {
      const socket = net.connect(env.control.port, "127.0.0.1");
      let buffer = "";
      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error("websocket timeout"));
      }, 3000);
      socket.on("connect", () => {
        socket.write(
          [
            "GET /ws HTTP/1.1",
            `Host: ${HOST}`,
            `Origin: ${ORIGIN}`,
            "Connection: Upgrade",
            "Upgrade: websocket",
            `Cookie: ${alice.cookie}`,
            "",
            "",
          ].join("\r\n"),
        );
      });
      socket.on("data", (chunk) => {
        buffer += chunk.toString();
        if (buffer.includes("101 Switching Protocols")) socket.write("ping");
        if (buffer.includes("echo:alice:ping")) {
          clearTimeout(timer);
          socket.end();
          resolve(buffer);
        }
      });
      socket.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    assert.match(upgraded, /101 Switching Protocols/);
    assert.match(upgraded, /echo:alice:ping/);

    const rejected = await new Promise((resolve, reject) => {
      const socket = net.connect(env.control.port, "127.0.0.1");
      let buffer = "";
      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error("upgrade rejection timeout"));
      }, 3000);
      socket.on("connect", () => {
        socket.write(
          [
            "GET /ws HTTP/1.1",
            `Host: ${HOST}`,
            "Connection: Upgrade",
            "Upgrade: websocket",
            `Cookie: ${alice.cookie}`,
            "",
            "",
          ].join("\r\n"),
        );
      });
      socket.on("data", (chunk) => {
        buffer += chunk.toString();
        clearTimeout(timer);
        socket.end();
        resolve(buffer);
      });
      socket.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    assert.match(rejected, /403/);
  } finally {
    await env.close();
  }
});

test("login attempts are rate limited", async () => {
  const env = await environment({ loginRateLimit: 1 });
  try {
    const first = await request(env.control.port, "/oauth/github/start?next=%2F");
    assert.equal(first.status, 302);
    const second = await request(env.control.port, "/oauth/github/start?next=%2F");
    assert.equal(second.status, 429);
  } finally {
    await env.close();
  }
});
