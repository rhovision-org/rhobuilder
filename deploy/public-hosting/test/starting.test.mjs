// Post-login startup interstitial: the OAuth callback lands on an immediate page, the
// authenticated status endpoint exposes the real instance phase, and failures are shown
// and retried explicitly without changing instance isolation or lifetimes.
import assert from "node:assert/strict";
import test from "node:test";

import {
  ORIGIN,
  request,
  sessionCookieFor,
  startControlPlane,
  startFakeDsh,
  startMockIdp,
  tempUser,
} from "./support.mjs";

function deferredGate() {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

async function environment({ configOverrides = {}, controllerGate = null } = {}) {
  const idp = await startMockIdp();
  const dsh = await startFakeDsh("alice");
  const alice = tempUser("alice", dsh.port, {
    provider: "github",
    subject: "gh-start",
  });
  const control = await startControlPlane({
    users: [alice],
    dsh: { alice: dsh },
    idp,
    configOverrides,
    controllerGate,
  });
  return {
    idp,
    dsh,
    alice,
    control,
    async close() {
      await control.close();
      await dsh.close();
      await idp.close();
    },
  };
}

function status(control, cookie) {
  return request(control.port, "/rhobuilder/api/instance/status", {
    headers: { cookie, accept: "application/json" },
  });
}

async function waitForStatus(control, cookie, phase, tries = 150) {
  let last;
  for (let attempt = 0; attempt < tries; attempt += 1) {
    last = await status(control, cookie);
    if (last.status === 200 && last.json?.phase === phase) return last;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail(`status never reached ${phase}: ${last?.status} ${last?.body || ""}`);
}

test("callback redirects to an immediate safe interstitial and requires a session", async () => {
  const gate = deferredGate();
  const env = await environment({ controllerGate: { start: () => gate.promise } });
  try {
    const alice = await sessionCookieFor(env.control, env.idp, env.alice, "github");
    assert.equal(alice.callback.headers.location, "/starting?next=%2F");

    // The page answers while the fake start is still held, so it never waits for acquire.
    const page = await Promise.race([
      request(env.control.port, "/starting?next=%2F", { headers: { cookie: alice.cookie } }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("interstitial blocked on startup")), 1000),
      ),
    ]);
    assert.equal(page.status, 200);
    assert.match(page.body, /Starting your isolated studio/);
    assert.match(page.body, /class="spinner"/);
    assert.match(page.body, /\/rhobuilder\/api\/instance\/status/);
    assert.match(page.body, /Try again/);
    assert.match(page.body, /Back to sign in/);
    assert.doesNotMatch(page.body, /launch-alice|dsh-auth|test-session-secret|secret-alice/);

    const nonce = page.headers["content-security-policy"].match(
      /script-src 'nonce-([^']+)'/,
    )?.[1];
    assert.ok(nonce, "interstitial has a script nonce");
    assert.doesNotMatch(
      page.headers["content-security-policy"],
      /script-src[^;]*unsafe-inline/,
    );
    assert.match(page.headers["content-security-policy"], /connect-src 'self'/);
    assert.ok(page.body.includes(`<script nonce="${nonce}">`));

    const second = await request(env.control.port, "/starting?next=%2F", {
      headers: { cookie: alice.cookie },
    });
    const secondNonce = second.headers["content-security-policy"].match(
      /script-src 'nonce-([^']+)'/,
    )?.[1];
    assert.ok(secondNonce);
    assert.notEqual(secondNonce, nonce, "each interstitial response gets a fresh nonce");

    const unauth = await request(env.control.port, "/starting?next=%2Fdesign");
    assert.equal(unauth.status, 302);
    assert.equal(unauth.headers.location, "/login?next=%2Fdesign");
    const unauthStatus = await status(env.control, "");
    assert.equal(unauthStatus.status, 401);
    assert.equal(unauthStatus.json.code, "signed-out");

    // next is sanitized and escaped; it never creates an auth loop or an open redirect.
    for (const unsafe of ["/starting?x=1", "/login", "/logout", "/oauth/github/start"]) {
      const sanitized = await request(
        env.control.port,
        `/starting?next=${encodeURIComponent(unsafe)}`,
        { headers: { cookie: alice.cookie } },
      );
      assert.match(sanitized.body, /data-next="\/"/, `${unsafe} becomes /`);
    }
    const escaped = await request(
      env.control.port,
      `/starting?next=${encodeURIComponent('/design"><script>alert(1)</script>')}`,
      { headers: { cookie: alice.cookie } },
    );
    assert.match(
      escaped.body,
      /data-next="\/design&quot;&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;"/,
    );
    assert.doesNotMatch(escaped.body, /data-next="\/design"><script>/);

    const loop = await sessionCookieFor(env.control, env.idp, env.alice, "github", {
      next: "/starting?next=%2Fevil",
    });
    assert.equal(loop.callback.headers.location, "/starting?next=%2F");
  } finally {
    gate.release();
    await env.close();
  }
});

test("status reports starting then ready without leasing and deduplicates starts", async () => {
  const gate = deferredGate();
  const env = await environment({ controllerGate: { start: () => gate.promise } });
  try {
    const alice = await sessionCookieFor(env.control, env.idp, env.alice, "github");

    const starting = await status(env.control, alice.cookie);
    assert.equal(starting.status, 200);
    assert.equal(starting.json.schema, "rhobuilder.instance-status/v1");
    assert.equal(starting.json.phase, "starting");
    assert.equal(starting.json.retryable, false);
    assert.equal(typeof starting.json.hint, "string");
    assert.deepEqual(Object.keys(starting.json).sort(), [
      "hint",
      "ok",
      "phase",
      "retryable",
      "schema",
    ]);
    assert.doesNotMatch(starting.body, /launch-alice|dsh-auth|secret|32000/);

    await new Promise((resolve) => setTimeout(resolve, 20));
    for (let i = 0; i < 4; i += 1) {
      const repeated = await status(env.control, alice.cookie);
      assert.equal(repeated.json.phase, "starting");
    }
    assert.equal(
      env.control.controller.calls.filter(([action]) => action === "start").length,
      1,
      "concurrent/repeated polls share one start attempt",
    );

    gate.release();
    const ready = await waitForStatus(env.control, alice.cookie, "ready");
    assert.equal(ready.json.retryable, false);
    assert.equal(env.control.app.instances.state("alice").leases, 0);

    // The status page prepared the instance without holding a lease; the studio request
    // still goes through the existing proxy/acquire path.
    const health = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: alice.cookie, accept: "application/json" },
    });
    assert.equal(health.status, 200);
    assert.equal(health.json.upstream, "alice");
    assert.equal(
      env.control.controller.calls.filter(([action]) => action === "start").length,
      1,
    );
  } finally {
    gate.release();
    await env.close();
  }
});

test("a failed start is retained, does not auto-retry and retries explicitly", async () => {
  const gate = deferredGate();
  let startAttempts = 0;
  const env = await environment({
    controllerGate: {
      async start() {
        startAttempts += 1;
        if (startAttempts === 1) throw new Error("controller failed at /secret/path");
        await gate.promise;
      },
    },
  });
  try {
    const alice = await sessionCookieFor(env.control, env.idp, env.alice, "github");

    const failed = await waitForStatus(env.control, alice.cookie, "error");
    assert.equal(failed.json.retryable, true);
    assert.match(failed.json.hint, /did not start/i);
    assert.doesNotMatch(failed.body, /secret\/path|controller failed/);
    await new Promise((resolve) => setTimeout(resolve, 20));
    for (let i = 0; i < 3; i += 1) {
      const polled = await status(env.control, alice.cookie);
      assert.equal(polled.json.phase, "error");
    }
    assert.equal(startAttempts, 1, "polling an error does not silently retry");

    const badRetry = await request(env.control.port, "/starting/retry?next=%2F", {
      method: "POST",
      headers: { cookie: alice.cookie },
    });
    assert.equal(badRetry.status, 403);
    assert.equal(startAttempts, 1);

    gate.release();
    const retry = await request(env.control.port, "/starting/retry?next=%2F", {
      method: "POST",
      headers: { cookie: alice.cookie, origin: ORIGIN },
    });
    assert.equal(retry.status, 303);
    assert.equal(retry.headers.location, "/starting?next=%2F");
    const ready = await waitForStatus(env.control, alice.cookie, "ready");
    assert.equal(ready.json.phase, "ready");
    assert.equal(startAttempts, 2);
  } finally {
    gate.release();
    await env.close();
  }
});

test("a start timeout reports a retryable error and a retry can succeed", async () => {
  let startAttempts = 0;
  const env = await environment({
    configOverrides: { startTimeoutMs: 60, pollMs: 10 },
    controllerGate: {
      async start() {
        startAttempts += 1;
      },
      async url() {
        return startAttempts === 1 ? "" : undefined;
      },
    },
  });
  try {
    const alice = await sessionCookieFor(env.control, env.idp, env.alice, "github");
    const timedOut = await waitForStatus(env.control, alice.cookie, "error");
    assert.equal(timedOut.json.retryable, true);
    assert.match(timedOut.json.hint, /did not start/i);
    assert.equal(startAttempts, 1);

    const retry = await request(env.control.port, "/starting/retry?next=%2F", {
      method: "POST",
      headers: { cookie: alice.cookie, origin: ORIGIN },
    });
    assert.equal(retry.status, 303);
    const ready = await waitForStatus(env.control, alice.cookie, "ready");
    assert.equal(ready.json.phase, "ready");
    assert.equal(startAttempts, 2);
  } finally {
    await env.close();
  }
});

test("signing out while preparation is starting cancels it and never restarts the unit", async () => {
  const gate = deferredGate();
  const env = await environment({ controllerGate: { start: () => gate.promise } });
  try {
    const alice = await sessionCookieFor(env.control, env.idp, env.alice, "github");
    const page = await request(env.control.port, "/starting?next=%2F", {
      headers: { cookie: alice.cookie },
    });
    assert.equal(page.status, 200);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(
      env.control.controller.calls.filter(([action]) => action === "start").length,
      1,
    );

    const signOut = await request(env.control.port, "/rhobuilder/api/session/sign-out", {
      method: "POST",
      headers: { cookie: alice.cookie, origin: ORIGIN, accept: "application/json" },
    });
    assert.equal(signOut.status, 200);
    gate.release();
    for (let i = 0; i < 100; i += 1) {
      if (env.control.app.instances.state("alice") === null) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(env.control.app.instances.state("alice"), null);
    assert.equal(
      env.control.controller.calls.filter(([action]) => action === "start").length,
      1,
      "a prepared start cancelled by sign-out cannot resurrect the instance",
    );
  } finally {
    gate.release();
    await env.close();
  }
});
