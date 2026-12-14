// The studio host reports which environment it runs in and, in public mode, the OAuth
// sign-in link. Provider keys and the wallet stay per instance in every mode.
import assert from "node:assert/strict";
import test from "node:test";

import { call, designApi } from "./host-support.mjs";

test("studio catalog and health expose the public environment and OAuth sign-in link", async () => {
  const { api } = designApi({
    environment: "public",
    hosted: true,
    publicUrl: "https://studio.example.com",
    publicAccount: "alice@example.com",
  });
  const catalog = await call(api, "/rhobuilder/api/studio/catalog");
  assert.equal(catalog.status, 200);
  const value = JSON.parse(catalog.body);
  assert.equal(value.environment, "public");
  assert.equal(value.signIn, "oauth");
  assert.equal(value.publicAccount, "alice@example.com");
  assert.equal(value.accountUrl, "https://studio.example.com/login");

  const health = await call(api, "/rhobuilder/api/health");
  const healthValue = JSON.parse(health.body);
  assert.equal(healthValue.environment, "public");
  assert.equal(healthValue.signIn, "oauth");
  assert.equal(healthValue.accountUrl, "https://studio.example.com/login");
});

test("local and private-hosted environments keep the launch-link sign-in path", async () => {
  const local = designApi({});
  const localValue = JSON.parse((await call(local.api, "/rhobuilder/api/studio/catalog")).body);
  assert.equal(localValue.environment, "local");
  assert.equal(localValue.signIn, "launch-link");
  assert.equal(localValue.accountUrl, undefined);
  assert.equal(localValue.publicAccount, undefined);

  const privateHosted = designApi({
    hosted: true,
    environment: "private-hosted",
    publicUrl: "https://alice.studio.example.com",
  });
  const privateValue = JSON.parse(
    (await call(privateHosted.api, "/rhobuilder/api/studio/catalog")).body,
  );
  assert.equal(privateValue.environment, "private-hosted");
  assert.equal(privateValue.signIn, "launch-link");
  assert.equal(privateValue.publicUrl, "https://alice.studio.example.com/");
  assert.equal(privateValue.accountUrl, undefined);
});
