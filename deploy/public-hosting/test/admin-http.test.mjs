// Server-owner administration over HTTP: config-derived admin identity, account
// moderation, runtime launch settings and the starting-interstitial toggle.
import assert from "node:assert/strict";
import test from "node:test";

import { createAccountStore } from "../src/accounts.mjs";
import {
  ORIGIN,
  request,
  sessionCookieFor,
  startControlPlane,
  startFakeDsh,
  startMockIdp,
  tempUser,
} from "./support.mjs";

async function environment({ configOverrides = {} } = {}) {
  const idp = await startMockIdp();
  const dshOwner = await startFakeDsh("owner");
  const dshAlice = await startFakeDsh("alice");
  const dshBob = await startFakeDsh("bob");
  const users = [
    tempUser("owner", dshOwner.port, {
      email: "Owner@Example.com",
      provider: "github",
      subject: "gh-owner",
    }),
    tempUser("alice", dshAlice.port, {
      email: "alice@example.com",
      provider: "github",
      subject: "gh-alice",
    }),
    tempUser("bob", dshBob.port, {
      email: "bob@example.com",
      provider: "github",
      subject: "gh-bob",
    }),
  ];
  const control = await startControlPlane({
    users,
    dsh: { owner: dshOwner, alice: dshAlice, bob: dshBob },
    idp,
    configOverrides: {
      adminEmails: ["owner@example.com"],
      ...configOverrides,
    },
  });
  return {
    idp,
    dshOwner,
    dshAlice,
    dshBob,
    users,
    userById: Object.fromEntries(users.map((user) => [user.id, user])),
    control,
    async close() {
      await control.close();
      await Promise.all([dshOwner.close(), dshAlice.close(), dshBob.close()]);
      await idp.close();
    },
  };
}

async function signIn(env, id) {
  return sessionCookieFor(env.control, env.idp, env.userById[id], "github");
}

function adminRequest(
  control,
  path,
  cookie,
  { method = "GET", body, rawBody, origin = ORIGIN, headers = {} } = {},
) {
  const finalHeaders = { cookie, accept: "application/json", ...headers };
  if (method === "POST" && origin) finalHeaders.origin = origin;
  return request(control.port, path, {
    method,
    body,
    rawBody,
    headers: finalHeaders,
  });
}

function adminForm(control, path, cookie, fields) {
  return request(control.port, path, {
    method: "POST",
    rawBody: new URLSearchParams(fields).toString(),
    headers: {
      cookie,
      origin: ORIGIN,
      "content-type": "application/x-www-form-urlencoded",
    },
  });
}

// @access:T-HOST-13
test("owner admin routes require config-derived admin identity and refuse self-action", async () => {
  const env = await environment({
    configOverrides: {
      adminEmails: ["OWNER@Example.com"],
      adminSubjects: ["github:gh-alice"],
    },
  });
  try {
    const owner = await signIn(env, "owner");
    const alice = await signIn(env, "alice");
    const bob = await signIn(env, "bob");

    const signedOutPage = await request(env.control.port, "/admin");
    assert.equal(signedOutPage.status, 302);
    assert.equal(signedOutPage.headers.location, "/login?next=%2Fadmin");
    const signedOutApi = await request(env.control.port, "/rhobuilder/api/admin/accounts");
    assert.equal(signedOutApi.status, 401);
    assert.equal(signedOutApi.json.code, "signed-out");

    const bobPage = await request(env.control.port, "/admin", {
      headers: { cookie: bob.cookie },
    });
    assert.equal(bobPage.status, 403);
    assert.match(bobPage.body, /do not have admin access/);
    const bobApi = await adminRequest(env.control, "/rhobuilder/api/admin/accounts", bob.cookie);
    assert.equal(bobApi.status, 403);
    assert.equal(bobApi.json.code, "forbidden");
    const bobModerate = await adminRequest(
      env.control,
      "/rhobuilder/api/admin/accounts/disable",
      bob.cookie,
      { method: "POST", body: { id: "alice" } },
    );
    assert.equal(bobModerate.status, 403);
    assert.equal(bobModerate.json.code, "forbidden");

    const missingOrigin = await adminRequest(
      env.control,
      "/rhobuilder/api/admin/accounts/disable",
      owner.cookie,
      { method: "POST", origin: null, body: { id: "bob" } },
    );
    assert.equal(missingOrigin.status, 403);
    assert.equal(missingOrigin.json.kind, "origin");

    const ownerPage = await request(env.control.port, "/admin", {
      headers: { cookie: owner.cookie },
    });
    assert.equal(ownerPage.status, 200);
    assert.match(ownerPage.body, /Server administration/);
    assert.match(ownerPage.body, /Starting interstitial/);
    assert.match(ownerPage.body, /alice@example\.com/);
    assert.match(ownerPage.body, /\/rhobuilder\/api\/admin\/accounts\/disable/);
    assert.doesNotMatch(ownerPage.body, /<script/i);
    assert.doesNotMatch(ownerPage.body, /gh-alice|test-session-secret|launch-/);

    const subjectAdmin = await adminRequest(
      env.control,
      "/rhobuilder/api/admin/accounts",
      alice.cookie,
    );
    assert.equal(subjectAdmin.status, 200);
    assert.equal(subjectAdmin.json.schema, "rhobuilder.admin-accounts/v1");
    assert.equal(subjectAdmin.json.accounts.length, 3);
    assert.ok(
      subjectAdmin.json.accounts.every(
        (account) => !("subject" in account) && account.subjectBound === true,
      ),
    );
    assert.doesNotMatch(subjectAdmin.body, /gh-owner|gh-alice|gh-bob/);

    for (const action of ["disable", "remove"]) {
      const self = await adminRequest(
        env.control,
        `/rhobuilder/api/admin/accounts/${action}`,
        owner.cookie,
        { method: "POST", body: { id: "owner" } },
      );
      assert.equal(self.status, 409);
      assert.equal(self.json.code, "self_action_refused");
    }
    assert.equal(env.control.accountStore.get("owner").status, "active");

    const invalid = await adminRequest(
      env.control,
      "/rhobuilder/api/admin/accounts/disable",
      owner.cookie,
      { method: "POST", body: { id: "../root" } },
    );
    assert.equal(invalid.status, 400);
    assert.equal(invalid.json.code, "invalid_id");
    const missing = await adminRequest(
      env.control,
      "/rhobuilder/api/admin/accounts/disable",
      owner.cookie,
      { method: "POST", body: { id: "u-missing" } },
    );
    assert.equal(missing.status, 404);
    assert.equal(missing.json.code, "not_found");

    const bobHealth = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: bob.cookie },
    });
    assert.equal(bobHealth.status, 200);
    assert.ok(env.control.controller.calls.some(([action, id]) => action === "start" && id === "bob"));

    const disabled = await adminRequest(
      env.control,
      "/rhobuilder/api/admin/accounts/disable",
      owner.cookie,
      { method: "POST", body: { id: "bob" } },
    );
    assert.equal(disabled.status, 200);
    assert.equal(disabled.json.action, "disable");
    assert.equal(disabled.json.status, "disabled");
    assert.equal(disabled.json.stopped, "stopped");
    assert.equal(env.control.accountStore.get("bob").status, "disabled");
    assert.ok(env.control.controller.calls.some(([action, id]) => action === "stop" && id === "bob"));
    const revoked = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: bob.cookie },
    });
    assert.equal(revoked.status, 403);

    const formDisable = await adminForm(
      env.control,
      "/rhobuilder/api/admin/accounts/disable",
      owner.cookie,
      { id: "bob" },
    );
    assert.equal(formDisable.status, 303);
    assert.equal(formDisable.headers.location, "/admin");
    assert.equal(env.control.accountStore.get("bob").status, "disabled");

    const enabled = await adminRequest(
      env.control,
      "/rhobuilder/api/admin/accounts/enable",
      owner.cookie,
      { method: "POST", body: { id: "bob" } },
    );
    assert.equal(enabled.status, 200);
    assert.equal(enabled.json.enabled, true);
    assert.equal(env.control.accountStore.get("bob").status, "active");

    const bobAgain = await signIn(env, "bob");
    assert.ok(bobAgain.cookie);
    const removed = await adminRequest(
      env.control,
      "/rhobuilder/api/admin/accounts/remove",
      owner.cookie,
      { method: "POST", body: { id: "bob" } },
    );
    assert.equal(removed.status, 200);
    assert.equal(removed.json.action, "remove");
    assert.equal(env.control.accountStore.get("bob"), null);
    const removedCookie = await request(env.control.port, "/rhobuilder/api/health", {
      headers: { cookie: bobAgain.cookie },
    });
    assert.equal(removedCookie.status, 401);
  } finally {
    await env.close();
  }
});

test("empty admin lists grant nobody admin access", async () => {
  const env = await environment({
    configOverrides: { adminEmails: [], adminSubjects: [] },
  });
  try {
    const owner = await signIn(env, "owner");
    const page = await request(env.control.port, "/admin", {
      headers: { cookie: owner.cookie },
    });
    assert.equal(page.status, 403);
    const api = await adminRequest(env.control, "/rhobuilder/api/admin/accounts", owner.cookie);
    assert.equal(api.status, 403);
  } finally {
    await env.close();
  }
});

// @access:T-HOST-14
// @state:SM-SET-001
test("runtime launch settings persist, apply immediately and reset to config", async () => {
  const env = await environment({
    configOverrides: {
      adminEmails: ["owner@example.com"],
      startingInterstitial: false,
    },
  });
  try {
    const owner = await signIn(env, "owner");
    assert.equal(owner.callback.headers.location, "/");

    const startingRedirect = await request(env.control.port, "/starting?next=%2Fdesign", {
      headers: { cookie: owner.cookie },
    });
    assert.equal(startingRedirect.status, 302);
    assert.equal(startingRedirect.headers.location, "/design");
    const retryRedirect = await request(
      env.control.port,
      "/starting/retry?next=%2Fdesign",
      {
        method: "POST",
        headers: { cookie: owner.cookie, origin: ORIGIN },
      },
    );
    assert.equal(retryRedirect.status, 303);
    assert.equal(retryRedirect.headers.location, "/design");
    assert.equal(
      env.control.controller.calls.some(([action]) => action === "start"),
      false,
    );
    const status = await adminRequest(env.control, "/rhobuilder/api/instance/status", owner.cookie);
    assert.equal(status.status, 200);
    assert.equal(status.json.schema, "rhobuilder.instance-status/v1");

    const initial = await adminRequest(env.control, "/rhobuilder/api/admin/settings", owner.cookie);
    assert.equal(initial.status, 200);
    assert.deepEqual(initial.json.settings.startingInterstitial, {
      key: "startingInterstitial",
      value: false,
      source: "config",
    });

    const setTrue = await adminRequest(env.control, "/rhobuilder/api/admin/settings", owner.cookie, {
      method: "POST",
      body: { key: "startingInterstitial", value: true },
    });
    assert.equal(setTrue.status, 200);
    assert.equal(setTrue.json.value, true);
    assert.equal(setTrue.json.source, "override");

    const reopened = createAccountStore({ file: env.control.accountsFile });
    assert.equal(reopened.getSetting("startingInterstitial"), "true");
    reopened.close();

    const alice = await signIn(env, "alice");
    assert.equal(alice.callback.headers.location, "/starting?next=%2F");
    const page = await request(env.control.port, "/starting?next=%2F", {
      headers: { cookie: alice.cookie },
    });
    assert.equal(page.status, 200);
    assert.match(page.body, /Starting your isolated studio/);

    const reset = await adminForm(env.control, "/rhobuilder/api/admin/settings", owner.cookie, {
      key: "startingInterstitial",
      reset: "1",
    });
    assert.equal(reset.status, 303);
    assert.equal(reset.headers.location, "/admin");
    const reopenedAfterReset = createAccountStore({ file: env.control.accountsFile });
    assert.equal(reopenedAfterReset.getSetting("startingInterstitial"), null);
    reopenedAfterReset.close();
    const afterReset = await adminRequest(env.control, "/rhobuilder/api/admin/settings", owner.cookie);
    assert.deepEqual(afterReset.json.settings.startingInterstitial, {
      key: "startingInterstitial",
      value: false,
      source: "config",
    });
    const bob = await signIn(env, "bob");
    assert.equal(bob.callback.headers.location, "/");
  } finally {
    await env.close();
  }
});

test("starting interstitial default can be disabled at runtime and reset", async () => {
  const env = await environment({
    configOverrides: { adminEmails: ["owner@example.com"] },
  });
  try {
    const owner = await signIn(env, "owner");
    assert.equal(owner.callback.headers.location, "/starting?next=%2F");
    const initial = await adminRequest(env.control, "/rhobuilder/api/admin/settings", owner.cookie);
    assert.deepEqual(initial.json.settings.startingInterstitial, {
      key: "startingInterstitial",
      value: true,
      source: "config",
    });

    const setFalse = await adminRequest(env.control, "/rhobuilder/api/admin/settings", owner.cookie, {
      method: "POST",
      body: { key: "startingInterstitial", value: false },
    });
    assert.equal(setFalse.status, 200);
    assert.equal(setFalse.json.value, false);
    assert.equal(setFalse.json.source, "override");

    const alice = await signIn(env, "alice");
    assert.equal(alice.callback.headers.location, "/");
    const startingRedirect = await request(env.control.port, "/starting?next=%2Fdesign", {
      headers: { cookie: alice.cookie },
    });
    assert.equal(startingRedirect.status, 302);
    assert.equal(startingRedirect.headers.location, "/design");
    const status = await adminRequest(env.control, "/rhobuilder/api/instance/status", alice.cookie);
    assert.equal(status.status, 200);

    const reset = await adminRequest(env.control, "/rhobuilder/api/admin/settings", owner.cookie, {
      method: "POST",
      body: { key: "startingInterstitial", reset: true },
    });
    assert.equal(reset.status, 200);
    assert.equal(reset.json.value, true);
    assert.equal(reset.json.source, "config");
    const bob = await signIn(env, "bob");
    assert.equal(bob.callback.headers.location, "/starting?next=%2F");
  } finally {
    await env.close();
  }
});

test("admin request bodies are bounded and validated", async () => {
  const env = await environment();
  try {
    const owner = await signIn(env, "owner");
    const wrongType = await adminRequest(env.control, "/rhobuilder/api/admin/settings", owner.cookie, {
      method: "POST",
      rawBody: "key=startingInterstitial&value=true",
      headers: { "content-type": "text/plain" },
    });
    assert.equal(wrongType.status, 415);
    assert.equal(wrongType.json.code, "unsupported_media_type");

    const tooLarge = await adminRequest(env.control, "/rhobuilder/api/admin/settings", owner.cookie, {
      method: "POST",
      rawBody: `{"x":"${"a".repeat(5000)}"}`,
      headers: { "content-type": "application/json" },
    });
    assert.equal(tooLarge.status, 413);
    assert.equal(tooLarge.json.code, "too_large");

    const malformed = await adminRequest(env.control, "/rhobuilder/api/admin/settings", owner.cookie, {
      method: "POST",
      rawBody: "{",
      headers: { "content-type": "application/json" },
    });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.json.code, "invalid_body");

    const unknownKey = await adminRequest(
      env.control,
      "/rhobuilder/api/admin/settings",
      owner.cookie,
      { method: "POST", body: { key: "otherSetting", value: true } },
    );
    assert.equal(unknownKey.status, 400);
    assert.equal(unknownKey.json.code, "invalid_setting");
    const badValue = await adminRequest(
      env.control,
      "/rhobuilder/api/admin/settings",
      owner.cookie,
      { method: "POST", body: { key: "startingInterstitial", value: "maybe" } },
    );
    assert.equal(badValue.status, 400);
    assert.equal(badValue.json.code, "invalid_setting");
  } finally {
    await env.close();
  }
});
