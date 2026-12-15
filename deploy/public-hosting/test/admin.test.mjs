import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { envFileText, provisionUser, runAdmin } from "../admin.mjs";
import { normalizeConfig } from "../src/config.mjs";
import { createRegistryStore, saveRegistry, SCHEMA } from "../src/registry.mjs";

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "rhobuilder-public-admin-"));
  const raw = {
    publicUrl: "https://studio.example.com",
    listen: "127.0.0.1:3090",
    stateDir: join(directory, "state"),
    usersFile: join(directory, "users.json"),
    homeRoot: join(directory, "home"),
    sessionSecret: "s".repeat(48),
    idleMinutes: 30,
    oauth: {
      github: { clientId: "id", clientSecret: "secret" },
    },
    instance: { envFileDir: join(directory, "env") },
  };
  const configPath = join(directory, "public.json");
  writeFileSync(configPath, JSON.stringify(raw, null, 2), { mode: 0o600 });
  return { directory, raw, configPath, config: normalizeConfig(raw) };
}

const fakeUnix = {
  exists: () => true,
  add() {
    throw new Error("should not add");
  },
  ids: () => ({ uid: 1000, gid: 1000 }),
  chown() {},
};

// @access:T-HOST-8
test("provisioning writes a private registry and a non-secret instance env file", () => {
  const env = fixture();
  const store = createRegistryStore(env.raw.usersFile);
  const { user, envFile } = provisionUser({
    config: env.config,
    registryStore: store,
    id: "alice",
    email: "Alice@Example.com",
    provider: "github",
    displayName: "Alice",
    unix: fakeUnix,
  });
  assert.equal(user.id, "alice");
  assert.equal(user.email, "alice@example.com");
  assert.equal(user.port, 32000);
  assert.equal(user.workspace, join(env.config.homeRoot, "alice", "rhobuilder-workspace"));
  assert.ok(existsSync(join(user.home, ".dsh")));
  assert.ok(existsSync(user.workspace));
  assert.ok(existsSync(user.stateDir));
  assert.equal(statSync(envFile).mode & 0o777, 0o600);
  assert.equal(statSync(env.raw.usersFile).mode & 0o777, 0o600);
  const text = readFileSync(envFile, "utf8");
  assert.match(text, /RHOBUILDER_PORT=32000/);
  assert.match(text, /RHOBUILDER_PUBLIC_URL=https:\/\/studio\.example\.com/);
  assert.match(text, /RHOBUILDER_TRUSTED_HOST=studio\.example\.com/);
  assert.match(text, /RHOBUILDER_PUBLIC_USER=Alice/);
  assert.doesNotMatch(text, /clientSecret|sessionSecret|API_KEY|secret/);

  const second = provisionUser({
    config: env.config,
    registryStore: store,
    id: "bob",
    email: "bob@example.com",
    provider: "google",
    unix: fakeUnix,
  });
  assert.equal(second.user.port, 32001);
  assert.throws(
    () =>
      provisionUser({
        config: env.config,
        registryStore: store,
        id: "bob2",
        email: "bob@example.com",
        provider: "google",
        unix: fakeUnix,
      }),
    /already registered/,
  );
  assert.throws(
    () =>
      provisionUser({
        config: env.config,
        registryStore: store,
        id: "Bad Id",
        email: "x@example.com",
        provider: "github",
        unix: fakeUnix,
      }),
    /Unix username/,
  );
});

test("admin list/disable/enable/remove updates the registry and env file", () => {
  const env = fixture();
  const store = createRegistryStore(env.raw.usersFile);
  provisionUser({
    config: env.config,
    registryStore: store,
    id: "alice",
    email: "alice@example.com",
    provider: "github",
    unix: fakeUnix,
  });
  const listed = runAdmin(["--config", env.configPath, "user", "list"]);
  assert.equal(listed.users.length, 1);
  assert.equal(listed.users[0].subjectBound, false);
  assert.equal(runAdmin(["--config", env.configPath, "user", "disable", "alice"]).enabled, false);
  assert.equal(runAdmin(["--config", env.configPath, "user", "enable", "alice"]).enabled, true);
  const removed = runAdmin(["--config", env.configPath, "user", "remove", "alice"]);
  assert.equal(removed.id, "alice");
  assert.equal(existsSync(join(env.config.instance.envFileDir, "alice.env")), false);
  assert.equal(Object.keys(store.get().users).length, 0);
});

test("admin remove --delete-home deletes only the user's home and state", () => {
  const env = fixture();
  const store = createRegistryStore(env.raw.usersFile);
  const { user } = provisionUser({
    config: env.config,
    registryStore: store,
    id: "alice",
    email: "alice@example.com",
    provider: "github",
    unix: fakeUnix,
  });
  assert.ok(existsSync(user.home));
  assert.ok(existsSync(user.stateDir));
  const removed = runAdmin([
    "--config",
    env.configPath,
    "user",
    "remove",
    "alice",
    "--delete-home",
  ]);
  assert.equal(removed.action, "remove");
  assert.equal(existsSync(user.home), false);
  assert.equal(existsSync(user.stateDir), false);
  assert.equal(existsSync(join(env.config.instance.envFileDir, "alice.env")), false);
  assert.equal(Object.keys(store.get().users).length, 0);
})

// @access:I-HOST-1
test("instance env text carries only non-secret public facts", () => {
  const env = fixture();
  const text = envFileText(
    {
      id: "alice",
      email: "alice@example.com",
      displayName: "Alice",
      port: 32123,
      home: "/home/alice",
      workspace: "/home/alice/rhobuilder-workspace",
      stateDir: "/var/lib/users/alice",
    },
    env.config,
  );
  assert.match(text, /RHOBUILDER_PORT=32123/);
  assert.doesNotMatch(text, /secret|key/i);
});

test("the admin CLI lists, disables and removes a provisioned user and refuses bad input", () => {
  const env = fixture();
  const store = createRegistryStore(env.raw.usersFile);
  provisionUser({
    config: env.config,
    registryStore: store,
    id: "alice",
    email: "alice@example.com",
    provider: "github",
    unix: fakeUnix,
  });
  const admin = join(dirname(fileURLToPath(import.meta.url)), "..", "admin.mjs");
  const run = (...args) =>
    spawnSync(process.execPath, [admin, "--config", env.configPath, ...args], {
      encoding: "utf8",
    });
  const listed = run("user", "list");
  assert.equal(listed.status, 0, listed.stderr);
  assert.equal(JSON.parse(listed.stdout).users[0].id, "alice");
  const disabled = run("user", "disable", "alice");
  assert.equal(disabled.status, 0, disabled.stderr);
  assert.equal(JSON.parse(disabled.stdout).enabled, false);
  const enabled = run("user", "enable", "alice");
  assert.equal(JSON.parse(enabled.stdout).enabled, true);
  const removed = run("user", "remove", "alice");
  assert.equal(removed.status, 0, removed.stderr);
  assert.equal(JSON.parse(removed.stdout).id, "alice");
  assert.equal(existsSync(join(env.config.instance.envFileDir, "alice.env")), false);
  const bad = run("user", "add", "bob");
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /requires --email and --provider|usage/);
});

test("an existing registry schema is required", () => {
  const directory = mkdtempSync(join(tmpdir(), "rhobuilder-public-registry-"));
  const file = join(directory, "users.json");
  writeFileSync(file, JSON.stringify({ schema: "wrong", users: {} }));
  assert.throws(() => createRegistryStore(file).reload(), /unexpected schema/);
  saveRegistry(file, { schema: SCHEMA, users: {} });
  assert.deepEqual(loadKeys(file), []);
});

function loadKeys(file) {
  return Object.keys(JSON.parse(readFileSync(file, "utf8")).users);
}
