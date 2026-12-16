// Normal self-service OAuth signup integration: verified Google/GitHub identities create
// their own account, session, runtime config and isolated studio with no invitation step.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";

import {
  ORIGIN,
  cookiePair,
  login,
  request,
  startControlPlane,
  startFakeDsh,
  startMockIdp,
} from "./support.mjs";

async function environment(configOverrides = {}) {
  const idp = await startMockIdp();
  let control;
  control = await startControlPlane({
    users: [],
    dsh: {},
    idp,
    configOverrides,
    createDsh: (id) =>
      startFakeDsh(id, control.accountStore.get(id)?.port || 0),
  });
  return {
    idp,
    control,
    async close() {
      await control.close();
      await idp.close();
    },
  };
}

function identity(provider, fields = {}) {
  const base =
    provider === "github"
      ? {
          provider: "github",
          subject: "gh-new-1",
          email: "new@example.com",
          emailVerified: true,
          displayName: "New User",
          login: "new-user",
        }
      : {
          provider: "google",
          subject: "google-new-1",
          email: "new-google@example.com",
          emailVerified: true,
          displayName: "Google User",
          login: "google-user",
        };
  return { ...base, ...fields };
}

async function loginAs(control, idp, provider, fields = {}) {
  const value = identity(provider, fields);
  idp.state.identity = value;
  const result = await login(control, idp, provider);
  const cookie = cookiePair(result.callback.headers["set-cookie"], "rb_public_session");
  return { ...result, identity: value, cookie };
}

test("login page uses normal Google/GitHub sign-in wording with no invitations", async () => {
  const env = await environment();
  try {
    const page = await request(env.control.port, "/login");
    assert.equal(page.status, 200);
    assert.match(page.body, /Sign in with GitHub/);
    assert.match(page.body, /Sign in with Google/);
    assert.match(page.body, /New accounts are created automatically/);
    assert.doesNotMatch(page.body, /invit|not invited/i);
  } finally {
    await env.close();
  }
});

test("unknown GitHub and Google identities sign up and reach isolated studios", async () => {
  const env = await environment();
  try {
    const github = await loginAs(env.control, env.idp, "github", {
      displayName: "New User\nINJECT=1",
    });
    assert.equal(github.callback.headers.location, "/starting?next=%2F");
    assert.ok(github.cookie, "GitHub signup issues a session");
    const githubAccount = env.control.accountStore.getBySubject("github", "gh-new-1");
    assert.ok(githubAccount);
    assert.match(githubAccount.id, /^u-[a-f0-9]{24}$/);
    assert.equal(githubAccount.email, "new@example.com");
    assert.equal(githubAccount.status, "active");
    assert.ok(githubAccount.port >= 32000 && githubAccount.port <= 32999);

    const google = await loginAs(env.control, env.idp, "google");
    assert.equal(google.callback.headers.location, "/starting?next=%2F");
    assert.ok(google.cookie, "Google signup issues a session");
    const googleAccount = env.control.accountStore.getBySubject("google", "google-new-1");
    assert.ok(googleAccount);
    assert.notEqual(googleAccount.id, githubAccount.id);
    assert.notEqual(googleAccount.port, githubAccount.port);
    assert.notEqual(googleAccount.email, githubAccount.email);

    // Each account gets its own runtime config file and instance unit id.
    const githubEnv = readFileSync(
      `${env.control.runtimeEnvDir}/${githubAccount.id}.env`,
      "utf8",
    );
    const googleEnv = readFileSync(
      `${env.control.runtimeEnvDir}/${googleAccount.id}.env`,
      "utf8",
    );
    assert.match(githubEnv, new RegExp(`RHOBUILDER_PORT=${githubAccount.port}`));
    assert.match(googleEnv, new RegExp(`RHOBUILDER_PORT=${googleAccount.port}`));
    assert.match(githubEnv, /RHOBUILDER_PUBLIC_USER=new@example\.com/);
    assert.doesNotMatch(githubEnv, /INJECT=1|secret|key/i);
    assert.equal(
      statSync(`${env.control.runtimeEnvDir}/${githubAccount.id}.env`).mode & 0o777,
      0o600,
    );
    assert.notEqual(
      `${env.control.runtimeEnvDir}/${githubAccount.id}.env`,
      `${env.control.runtimeEnvDir}/${googleAccount.id}.env`,
    );

    // Each session reaches only its own fake studio instance.
    for (const [account, cookie] of [
      [githubAccount, github.cookie],
      [googleAccount, google.cookie],
    ]) {
      const health = await request(env.control.port, "/rhobuilder/api/health", {
        headers: { cookie, accept: "application/json" },
      });
      assert.equal(health.status, 200);
      assert.equal(health.json.upstream, account.id);
    }
    const startedIds = env.control.controller.calls
      .filter(([action]) => action === "start")
      .map(([, id]) => id);
    assert.ok(startedIds.includes(githubAccount.id));
    assert.ok(startedIds.includes(googleAccount.id));
    assert.ok(env.control.createdDsh.length >= 2);
  } finally {
    await env.close();
  }
});

test("returning identities reuse their account across email changes and sign-ups are single-flight", async () => {
  const env = await environment();
  try {
    const first = await loginAs(env.control, env.idp, "github");
    assert.ok(first.cookie);
    const account = env.control.accountStore.getBySubject("github", "gh-new-1");

    const changedEmail = await loginAs(env.control, env.idp, "github", {
      email: "renamed@example.com",
    });
    assert.ok(changedEmail.cookie);
    assert.equal(
      env.control.accountStore.getBySubject("github", "gh-new-1").id,
      account.id,
      "subject remains the identity anchor after an email change",
    );
    assert.equal(env.control.accountStore.list().length, 1);

    // Two simultaneous first sign-ins for one new identity create one account.
    const concurrentIdentity = identity("google", {
      subject: "google-concurrent",
      email: "concurrent@example.com",
    });
    env.idp.state.identity = concurrentIdentity;
    const [a, b] = await Promise.all([
      login(env.control, env.idp, "google"),
      login(env.control, env.idp, "google"),
    ]);
    assert.equal(a.callback.headers.location, "/starting?next=%2F");
    assert.equal(b.callback.headers.location, "/starting?next=%2F");
    assert.ok(cookiePair(a.callback.headers["set-cookie"], "rb_public_session"));
    assert.ok(cookiePair(b.callback.headers["set-cookie"], "rb_public_session"));
    const concurrent = env.control.accountStore.getBySubject("google", "google-concurrent");
    assert.ok(concurrent);
    assert.equal(
      env.control.accountStore.list().filter((row) => row.email === "concurrent@example.com")
        .length,
      1,
    );
  } finally {
    await env.close();
  }
});

test("disabled, unverified, conflicting and policy-refused identities cannot sign up", async () => {
  const env = await environment();
  try {
    const created = await loginAs(env.control, env.idp, "github");
    assert.ok(created.cookie);
    const account = env.control.accountStore.getBySubject("github", "gh-new-1");

    env.control.accountStore.setStatus(account.id, "disabled");
    const disabled = await loginAs(env.control, env.idp, "github");
    assert.match(disabled.callback.headers.location, /error=account_disabled/);
    assert.equal(disabled.cookie, "");
    assert.equal(env.control.accountStore.list().length, 1);

    env.control.accountStore.setStatus(account.id, "active");
    const unverified = await loginAs(env.control, env.idp, "google", {
      subject: "google-unverified",
      email: "unverified@example.com",
      emailVerified: false,
    });
    assert.match(unverified.callback.headers.location, /error=email_not_verified/);
    assert.equal(unverified.cookie, "");
    assert.equal(
      env.control.accountStore.getBySubject("google", "google-unverified"),
      null,
    );

    const conflict = await loginAs(env.control, env.idp, "github", {
      subject: "gh-conflict",
      email: "new@example.com",
    });
    assert.match(conflict.callback.headers.location, /error=identity_conflict/);
    assert.equal(conflict.cookie, "");
    assert.equal(env.control.accountStore.getBySubject("github", "gh-conflict"), null);
    assert.equal(env.control.accountStore.list().length, 1);
  } finally {
    await env.close();
  }
});

test("allowedDomains is an admission policy that refuses outside domains without an account", async () => {
  const env = await environment({ allowedDomains: ["allowed.example"] });
  try {
    const denied = await loginAs(env.control, env.idp, "github", {
      subject: "gh-outside",
      email: "person@outside.example",
    });
    assert.match(denied.callback.headers.location, /error=domain_not_allowed/);
    assert.equal(denied.cookie, "");
    assert.equal(env.control.accountStore.list().length, 0);

    const allowed = await loginAs(env.control, env.idp, "github", {
      subject: "gh-inside",
      email: "person@allowed.example",
    });
    assert.equal(allowed.callback.headers.location, "/starting?next=%2F");
    assert.ok(allowed.cookie);
    assert.equal(env.control.accountStore.list().length, 1);
  } finally {
    await env.close();
  }
});
