import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { runAdmin } from "../admin.mjs";
import { createAccountStore } from "../src/accounts.mjs";
import { normalizeConfig } from "../src/config.mjs";
import { migrateLegacy } from "../migrate.mjs";
import { runtimeEnvText } from "../src/runtime-env.mjs";

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "rhobuilder-public-admin-"));
  const stateDir = join(directory, "state");
  const raw = {
    publicUrl: "https://studio.example.com",
    listen: "127.0.0.1:3090",
    stateDir,
    accountsFile: join(stateDir, "accounts.sqlite3"),
    usersFile: join(directory, "legacy-users.json"),
    homeRoot: join(directory, "home"),
    sessionSecret: "s".repeat(48),
    idleMinutes: 30,
    oauth: {
      github: { clientId: "id", clientSecret: "secret" },
    },
    instance: {
      helper: ["/bin/true"],
      runtimeEnvDir: join(stateDir, "accounts"),
      privateStateRoot: join(directory, "private"),
    },
  };
  const configPath = join(directory, "public.json");
  writeFileSync(configPath, JSON.stringify(raw, null, 2), { mode: 0o600 });
  return { directory, raw, configPath, config: normalizeConfig(raw) };
}

// @access:T-HOST-8
test("accounts are created by sign-in and admin only moderates them", () => {
  const env = fixture();
  const store = createAccountStore({ file: env.config.accountsFile });
  const first = store.admit(
    { provider: "github", subject: "gh-1", email: "alice@example.com" },
    { portRange: [32000, 32001] },
  );
  const second = store.admit(
    { provider: "google", subject: "g-1", email: "bob@example.com" },
    { portRange: [32000, 32001] },
  );
  store.close();
  assert.notEqual(first.account.id, second.account.id);

  const listed = runAdmin(["--config", env.configPath, "account", "list"]);
  assert.equal(listed.accounts.length, 2);
  assert.equal(listed.accounts.find((row) => row.email === "alice@example.com").subjectBound, true);

  const disabled = runAdmin(["--config", env.configPath, "account", "disable", first.account.id]);
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.status, "disabled");
  const enabled = runAdmin(["--config", env.configPath, "account", "enable", first.account.id]);
  assert.equal(enabled.enabled, true);

  const removed = runAdmin(["--config", env.configPath, "account", "remove", second.account.id]);
  assert.equal(removed.action, "remove");
  const after = runAdmin(["--config", env.configPath, "account", "list"]);
  assert.equal(after.accounts.length, 1);
  assert.equal(after.accounts[0].id, first.account.id);
});

test("admin CLI reads, sets and resets runtime launch settings", () => {
  const env = fixture();
  const initial = runAdmin(["--config", env.configPath, "setting", "get", "startingInterstitial"]);
  assert.equal(initial.action, "get");
  assert.equal(initial.key, "startingInterstitial");
  assert.equal(initial.value, true);
  assert.equal(initial.source, "config");

  const set = runAdmin([
    "--config",
    env.configPath,
    "setting",
    "set",
    "startingInterstitial",
    "false",
  ]);
  assert.equal(set.action, "set");
  assert.equal(set.value, false);
  assert.equal(set.source, "override");

  const read = runAdmin(["--config", env.configPath, "setting", "get", "startingInterstitial"]);
  assert.equal(read.value, false);
  assert.equal(read.source, "override");

  const reset = runAdmin(["--config", env.configPath, "setting", "reset", "startingInterstitial"]);
  assert.equal(reset.action, "reset");
  assert.equal(reset.value, true);
  assert.equal(reset.source, "config");

  assert.throws(
    () => runAdmin(["--config", env.configPath, "setting", "get", "otherSetting"]),
    /unknown setting/,
  );
  assert.throws(
    () =>
      runAdmin(["--config", env.configPath, "setting", "set", "startingInterstitial", "maybe"]),
    /true or false/,
  );
  assert.throws(
    () => runAdmin(["--config", env.configPath, "setting", "set", "startingInterstitial"]),
    /usage/,
  );
});

test("admin refuses unknown accounts and bad input", () => {
  const env = fixture();
  assert.throws(
    () => runAdmin(["--config", env.configPath, "account", "disable", "../root"]),
    /account id/,
  );
  assert.throws(
    () => runAdmin(["--config", env.configPath, "account", "disable", "u-missing"]),
    /does not exist/,
  );
  const admin = join(dirname(fileURLToPath(import.meta.url)), "..", "admin.mjs");
  const bad = spawnSync(process.execPath, [admin, "--config", env.configPath], {
    encoding: "utf8",
  });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /usage/);
});

test("legacy registry migration preserves accounts and copies data idempotently", () => {
  const env = fixture();
  const legacyHome = join(env.config.legacyHomeRoot, "alice");
  mkdirSync(join(legacyHome, ".dsh"), { recursive: true });
  mkdirSync(join(legacyHome, "rhobuilder-workspace"), { recursive: true });
  writeFileSync(join(legacyHome, ".dsh", "settings.json"), '{"ok":true}');
  writeFileSync(join(legacyHome, "rhobuilder-workspace", "file.txt"), "workspace");
  mkdirSync(dirname(env.config.legacyUsersFile), { recursive: true });
  writeFileSync(
    env.config.legacyUsersFile,
    JSON.stringify({
      schema: "rhobuilder.public-users/v1",
      users: {
        alice: {
          id: "alice",
          email: "alice@example.com",
          provider: "github",
          subject: "gh-alice",
          port: 32000,
          home: legacyHome,
          workspace: join(legacyHome, "rhobuilder-workspace"),
          stateDir: join(env.config.stateDir, "users", "alice"),
          enabled: false,
          epoch: 3,
        },
      },
      epochs: { alice: 3 },
    }),
    { mode: 0o600 },
  );
  const first = migrateLegacy({ config: env.config });
  assert.equal(first.imported, 1);
  const target = join(env.config.privateStateRoot, "rhobuilder-instance-alice");
  assert.equal(readFileSync(join(target, ".dsh", "settings.json"), "utf8"), '{"ok":true}');
  assert.equal(readFileSync(join(target, "workspace", "file.txt"), "utf8"), "workspace");
  assert.ok(existsSync(`${env.config.legacyUsersFile}.pre-open-signup.bak`));
  assert.equal(statSync(env.config.legacyUsersFile).mode & 0o777, 0o600);
  assert.equal(statSync(env.config.accountsFile).mode & 0o777, 0o600);

  const store = createAccountStore({ file: env.config.accountsFile });
  const imported = store.get("alice");
  assert.equal(imported.subject, "gh-alice");
  assert.equal(imported.status, "disabled");
  assert.equal(imported.port, 32000);
  assert.equal(imported.epoch, 3);
  store.close();

  const second = migrateLegacy({ config: env.config });
  assert.equal(second.imported, 0);
  assert.equal(second.existing, 1);
  assert.equal(second.copied.length, 0);
});

// @access:I-HOST-1
test("runtime env text carries only non-secret public facts and a sanitized label", () => {
  const env = fixture();
  const text = runtimeEnvText(
    {
      id: "u-123",
      email: "alice@example.com\nINJECT=1",
      port: 32123,
      displayName: "Alice",
    },
    env.config,
  );
  assert.match(text, /RHOBUILDER_PORT=32123/);
  assert.match(text, /RHOBUILDER_PUBLIC_USER=alice@example\.com_INJECT_1/);
  assert.doesNotMatch(text, /INJECT=1/);
  assert.doesNotMatch(text, /secret|key/i);
});
