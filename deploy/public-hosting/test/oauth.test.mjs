import assert from "node:assert/strict";
import test from "node:test";

import { normalizeConfig } from "../src/config.mjs";
import {
  OAuthError,
  authorizationUrl,
  exchangeCode,
  fetchIdentity,
  pkcePair,
} from "../src/oauth.mjs";
import { startMockIdp } from "./support.mjs";

function baseRaw(overrides = {}) {
  return {
    publicUrl: "https://studio.example.com",
    listen: "127.0.0.1:3090",
    sessionSecret: "s".repeat(48),
    oauth: {
      github: { clientId: "gh-id", clientSecret: "gh-secret" },
    },
    ...overrides,
  };
}

test("config rejects unsafe public URLs, listeners, secrets and missing providers", () => {
  assert.throws(() => normalizeConfig(baseRaw({ publicUrl: "https://x.test/app" })), /path prefix/);
  assert.throws(() => normalizeConfig(baseRaw({ publicUrl: "https://u:p@x.test" })), /credentials/);
  assert.throws(() => normalizeConfig(baseRaw({ listen: "0.0.0.0:3090" })), /loopback/);
  assert.throws(() => normalizeConfig(baseRaw({ sessionSecret: "short" })), /at least 32/);
  assert.throws(() => normalizeConfig(baseRaw({ oauth: {} })), /at least one OAuth/);
});

test("environment variables are not accepted as secret fallbacks", () => {
  const raw = baseRaw({ sessionSecret: undefined });
  delete raw.sessionSecret;
  assert.throws(
    () =>
      normalizeConfig(raw, {
        RHOBUILDER_PUBLIC_SESSION_SECRET: "x".repeat(64),
        RHOBUILDER_PUBLIC_GITHUB_CLIENT_SECRET: "y".repeat(32),
      }),
    /missing sessionSecretFile/,
  );
  const secretless = baseRaw({ oauth: { github: { clientId: "gh-id" } } });
  assert.throws(
    () =>
      normalizeConfig(secretless, {
        RHOBUILDER_PUBLIC_GITHUB_CLIENT_SECRET: "y".repeat(32),
      }),
    /missing clientSecretFile/,
  );
})

test("config normalizes public authority, secure cookies and OAuth defaults", () => {
  const config = normalizeConfig(baseRaw());
  assert.equal(config.authority, "studio.example.com");
  assert.equal(config.origin, "https://studio.example.com");
  assert.equal(config.secureCookies, true);
  assert.equal(config.oauth.github.redirectUri, "https://studio.example.com/oauth/github/callback");
  assert.equal(config.oauth.github.authorizeUrl, "https://github.com/login/oauth/authorize");
  assert.equal(config.idleMinutes, 30);
  assert.equal(config.maxActive, 10);
  assert.equal(config.startingInterstitial, true);
  assert.deepEqual(config.adminEmails, []);
  assert.deepEqual(config.adminSubjects, []);
});

test("config validates owner admin lists and the starting interstitial toggle", () => {
  const config = normalizeConfig(
    baseRaw({
      startingInterstitial: false,
      adminEmails: [" Owner@Example.COM ", "owner@example.com"],
      adminSubjects: ["GitHub:12345", "google:abc-DEF"],
    }),
  );
  assert.equal(config.startingInterstitial, false);
  assert.deepEqual(config.adminEmails, ["owner@example.com"]);
  assert.deepEqual(config.adminSubjects, ["github:12345", "google:abc-DEF"]);

  assert.throws(() => normalizeConfig(baseRaw({ startingInterstitial: "false" })), /boolean/);
  assert.throws(() => normalizeConfig(baseRaw({ adminEmails: "owner@example.com" })), /array/);
  assert.throws(() => normalizeConfig(baseRaw({ adminEmails: ["not-an-email"] })), /email/);
  assert.throws(
    () => normalizeConfig(baseRaw({ adminSubjects: ["gitlab:123"] })),
    /provider:subject/,
  );
  assert.throws(
    () => normalizeConfig(baseRaw({ adminSubjects: ["github:"] })),
    /provider:subject/,
  );
});

test("PKCE and the authorization URL carry the required OAuth parameters", () => {
  const { verifier, challenge } = pkcePair();
  assert.ok(verifier.length >= 43);
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
  const config = normalizeConfig(baseRaw());
  const href = authorizationUrl(config.oauth.github, {
    state: "state-1",
    challenge,
  });
  const url = new URL(href);
  assert.equal(url.origin + url.pathname, "https://github.com/login/oauth/authorize");
  assert.equal(url.searchParams.get("client_id"), "gh-id");
  assert.equal(url.searchParams.get("redirect_uri"), config.oauth.github.redirectUri);
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("state"), "state-1");
  assert.equal(url.searchParams.get("code_challenge"), challenge);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.has("client_secret"), false);
});

test("GitHub exchange verifies the code and requires a verified email", async () => {
  const idp = await startMockIdp({ clients: { "gh-id": "gh-secret" } });
  try {
    const config = normalizeConfig(
      baseRaw({
        oauth: {
          github: {
            clientId: "gh-id",
            clientSecret: "gh-secret",
            tokenUrl: `${idp.url}/token`,
            userUrl: `${idp.url}/user`,
            emailsUrl: `${idp.url}/emails`,
          },
        },
      }),
    );
    const provider = config.oauth.github;
    const token = await exchangeCode(provider, { code: "good", verifier: "verifier" });
    assert.equal(token, "test-access-token");
    const identity = await fetchIdentity(provider, { accessToken: token });
    assert.equal(identity.provider, "github");
    assert.equal(identity.subject, "github-1");
    assert.equal(identity.email, "alice@example.com");
    assert.equal(identity.emailVerified, true);

    await assert.rejects(
      exchangeCode(provider, { code: "bad", verifier: "verifier" }),
      (error) => error instanceof OAuthError && error.code === "token_exchange",
    );
    await assert.rejects(
      exchangeCode({ ...provider, clientSecret: "wrong-secret" }, { code: "good", verifier: "verifier" }),
      (error) => error instanceof OAuthError && error.code === "token_exchange",
    );

    idp.state.identity.emailVerified = false;
    await assert.rejects(
      fetchIdentity(provider, { accessToken: token }),
      (error) => error instanceof OAuthError && error.code === "email_not_verified",
    );
  } finally {
    await idp.close();
  }
});

test("Google identity preserves the verified flag", async () => {
  const idp = await startMockIdp({ clients: { "g-id": "g-secret" } });
  try {
    const config = normalizeConfig(
      baseRaw({
        oauth: {
          google: {
            clientId: "g-id",
            clientSecret: "g-secret",
            tokenUrl: `${idp.url}/token`,
            userUrl: `${idp.url}/user`,
          },
        },
      }),
    );
    idp.state.identity = {
      provider: "google",
      subject: "google-9",
      email: "bob@example.com",
      emailVerified: true,
      displayName: "Bob",
    };
    const identity = await fetchIdentity(config.oauth.google, { accessToken: "t" });
    assert.equal(identity.provider, "google");
    assert.equal(identity.subject, "google-9");
    assert.equal(identity.emailVerified, true);
    idp.state.identity.emailVerified = false;
    const unverified = await fetchIdentity(config.oauth.google, { accessToken: "t" });
    assert.equal(unverified.emailVerified, false);
  } finally {
    await idp.close();
  }
});
