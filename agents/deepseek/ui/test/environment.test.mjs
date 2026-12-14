// Client sign-in copy selects the OAuth account link in public mode and keeps the launch
// link paste flow for local and private-hosted instances.
import assert from "node:assert/strict";
import test from "node:test";

import { loadClient } from "./harness.mjs";

const { internals } = loadClient({});

test("the signed-out notice uses the OAuth account link in public mode", () => {
  const copy = internals.noticeCopy("signed-out", {
    hosted: true,
    environment: "public",
    signIn: "oauth",
    accountUrl: "https://studio.example.com/login",
  });
  assert.equal(copy.signInMode, "account");
  assert.equal(copy.accountUrl, "https://studio.example.com/login");
  assert.equal(copy.title, "Signed out");
});

test("local and private-hosted instances keep the launch-link paste flow", () => {
  const local = internals.noticeCopy("signed-out", { hosted: false });
  assert.equal(local.signInMode, "paste");
  assert.equal(local.accountUrl, undefined);
  const privateHosted = internals.noticeCopy("signed-out", {
    hosted: true,
    environment: "private-hosted",
    signIn: "launch-link",
  });
  assert.equal(privateHosted.signInMode, "paste");
  assert.equal(privateHosted.accountUrl, undefined);
});
