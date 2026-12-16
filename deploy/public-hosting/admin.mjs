#!/usr/bin/env node
// Moderation CLI for public-hosting accounts. Accounts are created automatically by
// verified OAuth sign-up; this tool only lists, disables, enables or removes accounts in
// the account database and reads/sets/resets allowlisted runtime launch settings. It never
// creates accounts or Unix users.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { createAccountStore, validateAccountId } from "./src/accounts.mjs";
import { normalizeConfig } from "./src/config.mjs";
import { resetSetting, resolveSetting, setSetting } from "./src/settings.mjs";

function usage() {
  return [
    "usage: admin.mjs --config <public.json> account list",
    "       admin.mjs --config <public.json> account disable <id>",
    "       admin.mjs --config <public.json> account enable <id>",
    "       admin.mjs --config <public.json> account remove <id>",
    "       admin.mjs --config <public.json> setting get <key>",
    "       admin.mjs --config <public.json> setting set <key> <true|false>",
    "       admin.mjs --config <public.json> setting reset <key>",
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
  const args = [...argv];
  let configPath = null;
  const index = args.indexOf("--config");
  if (index >= 0) {
    configPath = args[index + 1];
    args.splice(index, 2);
  }
  if (!configPath || !["account", "user", "setting"].includes(args[0]) || !args[1]) {
    throw new Error(usage());
  }
  const raw = JSON.parse(readFileSync(configPath, "utf8"));
  const config = normalizeConfig(raw, env);
  const store = createAccountStore({ file: config.accountsFile });
  const action = args[1];
  try {
    if (args[0] === "setting") {
      const key = args[2];
      if (!key) throw new Error(usage());
      if (action === "get") {
        return { action: "get", ...resolveSetting(store, config, key) };
      }
      if (action === "set") {
        if (args.length < 4) throw new Error(usage());
        return { action: "set", ...setSetting(store, config, key, args[3]) };
      }
      if (action === "reset") {
        return { action: "reset", ...resetSetting(store, config, key) };
      }
      throw new Error(usage());
    }
    if (action === "list") {
      const accounts = store.list().map((account) => ({
        id: account.id,
        email: account.email,
        provider: account.provider,
        status: account.status,
        enabled: account.status === "active",
        port: account.port,
        subjectBound: Boolean(account.subject),
        createdAt: account.createdAt,
        lastLoginAt: account.lastLoginAt,
      }));
      return { action: "list", accounts };
    }
    const id = args[2];
    validateAccountId(id);
    if (action === "disable" || action === "enable") {
      const existing = store.get(id);
      if (!existing) throw new Error(`account ${id} does not exist`);
      const status = action === "disable" ? "disabled" : "active";
      const stopped = action === "disable" ? stopInstance(config, id) : "not-needed";
      const account = store.setStatus(id, status);
      return { action, id, status: account.status, enabled: account.status === "active", stopped };
    }
    if (action === "remove") {
      const existing = store.get(id);
      if (!existing) throw new Error(`account ${id} does not exist`);
      const stopped = stopInstance(config, id);
      if (!store.remove(id)) throw new Error(`account ${id} does not exist`);
      return {
        action: "remove",
        id,
        stopped,
        next: "sessions were revoked; the account record was removed; systemd-managed state was retained for operator review",
      };
    }
    throw new Error(usage());
  } finally {
    store.close();
  }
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
