import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { checkLaunchConfig } from "../src/launch-check.mjs";

function fixture(overrides = {}, secretMode = 0o600) {
  const directory = mkdtempSync(join(tmpdir(), "rhobuilder-public-check-"));
  const sessionSecret = join(directory, "session-secret");
  const clientSecret = join(directory, "client-secret");
  writeFileSync(sessionSecret, "s".repeat(48), { mode: secretMode });
  writeFileSync(clientSecret, "c".repeat(32), { mode: secretMode });
  chmodSync(sessionSecret, secretMode);
  chmodSync(clientSecret, secretMode);
  const raw = {
    publicUrl: "https://studio.example.com",
    listen: "127.0.0.1:3090",
    stateDir: join(directory, "state"),
    usersFile: join(directory, "users.json"),
    sessionSecretFile: sessionSecret,
    oauth: {
      github: {
        clientId: "id",
        clientSecretFile: clientSecret,
      },
    },
    ...overrides,
  };
  const path = join(directory, "public.json");
  writeFileSync(path, JSON.stringify(raw, null, 2), { mode: 0o600 });
  return { directory, path, sessionSecret, clientSecret };
}

test("a valid https config with 0600 secrets passes the launch check", () => {
  const env = fixture();
  const result = checkLaunchConfig(env.path, {});
  assert.equal(result.ok, true, result.problems.join("; "));
  assert.equal(result.summary.publicUrl, "https://studio.example.com");
  assert.deepEqual(result.summary.providers, ["github"]);
  assert.doesNotMatch(JSON.stringify(result), /s{48}|c{32}/);
});

// @access:T-HOST-7
test("world-readable secret files are refused", () => {
  const env = fixture({}, 0o644);
  const result = checkLaunchConfig(env.path, {});
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((problem) => /use 0600/.test(problem)));
});

test("plain http needs the explicit local-testing override", () => {
  const env = fixture({ publicUrl: "http://studio.test" });
  assert.equal(checkLaunchConfig(env.path, {}).ok, false);
  const allowed = checkLaunchConfig(env.path, { RHOBUILDER_PUBLIC_ALLOW_HTTP: "1" });
  assert.equal(allowed.ok, true, allowed.problems.join("; "));
});

test("inline secrets require a 0600 config file", () => {
  const directory = mkdtempSync(join(tmpdir(), "rhobuilder-public-inline-"));
  const raw = {
    publicUrl: "https://studio.example.com",
    listen: "127.0.0.1:3090",
    stateDir: join(directory, "state"),
    usersFile: join(directory, "users.json"),
    sessionSecret: "s".repeat(48),
    oauth: { github: { clientId: "id", clientSecret: "secret" } },
  };
  const path = join(directory, "public.json");
  writeFileSync(path, JSON.stringify(raw), { mode: 0o644 });
  chmodSync(path, 0o644);
  const bad = checkLaunchConfig(path, {});
  assert.equal(bad.ok, false);
  assert.ok(bad.problems.some((problem) => /inline secrets/.test(problem)));
  chmodSync(path, 0o600);
  assert.equal(checkLaunchConfig(path, {}).ok, true);
});
