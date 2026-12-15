#!/usr/bin/env node
// Root-run provisioning for public hosting. Creates/lists/removes a user's registry entry,
// directory layout and instance env file. Never prints or stores provider API keys.
import { execFileSync } from "node:child_process";
import {
  chownSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { normalizeConfig } from "./src/config.mjs";
import {
  addUser,
  allocatePort,
  createRegistryStore,
  revokeEpoch,
  validateUserId,
} from "./src/registry.mjs";

export function envFileText(user, config) {
  return [
    `# rhobuilder public instance ${user.id}`,
    `RHOBUILDER_PORT=${user.port}`,
    `RHOBUILDER_DSH_HOME=${join(user.home, ".dsh")}`,
    `RHOBUILDER_WORKSPACE=${user.workspace}`,
    `RHOBUILDER_PUBLIC_URL=${config.origin}`,
    `RHOBUILDER_TRUSTED_HOST=${config.authority}`,
    `RHOBUILDER_PUBLIC_USER=${String(user.displayName || user.email).replace(/[\r\n]/g, " ")}`,
    `RHOBUILDER_IDLE_MINUTES=${config.idleMinutes}`,
    "",
  ].join("\n");
}

function unixTools() {
  return {
    exists(id) {
      try {
        execFileSync("/usr/bin/id", ["-u", id], { stdio: "ignore" });
        return true;
      } catch {
        return false;
      }
    },
    add(id, home) {
      execFileSync(
        "/usr/sbin/useradd",
        ["--create-home", "--home-dir", home, "--shell", "/usr/sbin/nologin", id],
        { stdio: "inherit" },
      );
    },
    ids(id) {
      const uid = Number(
        execFileSync("/usr/bin/id", ["-u", id], { encoding: "utf8" }).trim(),
      );
      const gid = Number(
        execFileSync("/usr/bin/id", ["-g", id], { encoding: "utf8" }).trim(),
      );
      return { uid, gid };
    },
    chown(path, uid, gid) {
      chownSync(path, uid, gid);
    },
  };
}

export function provisionUser({
  config,
  registryStore,
  id,
  email,
  provider,
  displayName = "",
  createUnixUser = false,
  unix = unixTools(),
}) {
  validateUserId(id);
  if (!/^[^@\s]+@[^@\s]+$/.test(String(email || ""))) {
    throw new Error("a valid email address is required");
  }
  if (!["github", "google"].includes(provider)) {
    throw new Error("provider must be github or google");
  }
  if (!unix.exists(id)) {
    if (!createUnixUser) {
      throw new Error(
        `Unix user ${id} does not exist; create it first or pass --create-user`,
      );
    }
    unix.add(id, join(config.homeRoot || "/home", id));
  }
  const registry = registryStore.get();
  const port = allocatePort(registry, config.portRange);
  const home = join(config.homeRoot || "/home", id);
  const user = {
    id,
    email: String(email).toLowerCase(),
    provider,
    displayName: String(displayName || ""),
    port,
    home,
    workspace: join(home, "rhobuilder-workspace"),
    stateDir: join(config.stateDir, "users", id),
    enabled: true,
  };
  let created = user;
  registryStore.update((current) => {
    created = addUser(current, user);
    return created;
  });
  user.epoch = created.epoch;
  const { uid, gid } = unix.ids(id);
  for (const path of [home, join(home, ".dsh"), user.workspace, user.stateDir]) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
    try {
      unix.chown(path, uid, gid);
    } catch {
      // A non-root test or an already-correct owner is fine.
    }
  }
  const envFile = join(config.instance.envFileDir, `${id}.env`);
  mkdirSync(dirname(envFile), { recursive: true, mode: 0o700 });
  writeFileSync(envFile, envFileText(user, config), { mode: 0o600 });
  return { user, envFile };
}

function parseFlags(args) {
  const flags = {};
  const rest = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      if (key === "create-user") flags.createUser = true;
      else if (key === "delete-home") flags.deleteHome = true;
      else {
        const value = args[index + 1];
        if (value === undefined) throw new Error(`--${key} needs a value`);
        flags[key] = value;
        index += 1;
      }
    } else {
      rest.push(arg);
    }
  }
  return { flags, rest };
}

function usage() {
  return [
    "usage: admin.mjs --config <public.json> user add <id> --email <email> --provider github|google [--display-name <name>] [--create-user]",
    "       admin.mjs --config <public.json> user list",
    "       admin.mjs --config <public.json> user remove <id> [--delete-home]",
    "       admin.mjs --config <public.json> user disable|enable <id>",
  ].join("\n");
}

function stopInstance(config, id) {
  const command = config.instance?.helperCommand;
  if (!Array.isArray(command) || command.length === 0) return "helper-unconfigured";
  try {
    execFileSync(command[0], [...command.slice(1), "stop", id], { stdio: "ignore" });
    return "stopped";
  } catch {
    return "stop-failed";
  }
}

export function runAdmin(argv, env = process.env) {
  const { flags, rest } = parseFlags(argv);
  if (!flags.config || rest[0] !== "user" || !rest[1]) {
    throw new Error(usage());
  }
  const raw = JSON.parse(readFileSync(flags.config, "utf8"));
  const config = normalizeConfig(raw, env);
  const registryStore = createRegistryStore(config.usersFile);
  const action = rest[1];
  const id = rest[2];
  if (action === "list") {
    const users = Object.values(registryStore.get().users).map((user) => ({
      id: user.id,
      email: user.email,
      provider: user.provider,
      port: user.port,
      enabled: user.enabled !== false,
      subjectBound: Boolean(user.subject),
      workspace: user.workspace,
    }));
    return { action: "list", users };
  }
  validateUserId(id);
  if (action === "add") {
    if (!flags.email || !flags.provider) {
      throw new Error("user add requires --email and --provider");
    }
    const result = provisionUser({
      config,
      registryStore,
      id,
      email: flags.email,
      provider: flags.provider,
      displayName: flags["display-name"] || "",
      createUnixUser: Boolean(flags.createUser),
    });
    return {
      action: "add",
      user: { ...result.user, subject: undefined },
      envFile: result.envFile,
      next: `systemctl daemon-reload; the user signs in via OAuth at ${config.origin}/login`,
    };
  }
  if (action === "remove") {
    const existing = registryStore.get().users?.[id];
    if (!existing) throw new Error(`user ${id} is not registered`);
    const stopped = stopInstance(config, id);
    registryStore.update((registry) => {
      revokeEpoch(registry, id);
      delete registry.users[id];
    });
    const envFile = join(config.instance.envFileDir, `${id}.env`);
    if (existsSync(envFile)) rmSync(envFile);
    const deleted = [];
    if (flags.deleteHome === true) {
      const homeRoot = resolve(config.homeRoot || "/home");
      const stateRoot = resolve(config.stateDir);
      const expectedHome = resolve(homeRoot, id);
      const expectedState = resolve(stateRoot, "users", id);
      const home = resolve(String(existing.home || ""));
      const state = resolve(String(existing.stateDir || ""));
      const contained = (root, target, label) => {
        const rel = relative(root, target);
        if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
          throw new Error(`${label} escapes its configured root`);
        }
      };
      contained(homeRoot, home, "user home");
      contained(stateRoot, state, "user state");
      if (home !== expectedHome || state !== expectedState) {
        throw new Error("refusing to delete a home or state path that does not match the user id");
      }
      for (const target of [home, state]) {
        if (existsSync(target)) {
          rmSync(target, { recursive: true, force: true });
          deleted.push(target);
        }
      }
    }
    return {
      action: "remove",
      id,
      stopped,
      ...(flags.deleteHome === true
        ? {
            deleted,
            next: "sessions and cached instances are revoked; the user home and state directory were deleted; the Unix account was retained",
          }
        : {
            dataKept: existing.workspace,
            next: "sessions and cached instances are revoked; per-user workspace and home data were not deleted",
          }),
    };
  }
  if (action === "disable" || action === "enable") {
    const existing = registryStore.get().users?.[id];
    if (!existing) throw new Error(`user ${id} is not registered`);
    const stopped = action === "disable" ? stopInstance(config, id) : "not-needed";
    registryStore.update((registry) => {
      registry.users[id].enabled = action === "enable";
      revokeEpoch(registry, id);
    });
    return { action, id, enabled: action === "enable", stopped };
  }
  throw new Error(usage());
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  try {
    const result = runAdmin(process.argv.slice(2));
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(`rhobuilder-public-admin: ${error.message}`);
    process.exit(2);
  }
}
