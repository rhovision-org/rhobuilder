#!/usr/bin/env node
// One-time, idempotent upgrade from the invitation-era Unix-account registry to the
// account database and systemd-managed private state directories. Run as root from
// deploy-public.sh; legacy data is copied (not deleted) so rollback remains possible.
import {
  chownSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import { createAccountStore } from "./src/accounts.mjs";
import { loadRegistry } from "./src/registry.mjs";
import { normalizeConfig } from "./src/config.mjs";

function chownLikeState(path, stateDir) {
  try {
    const owner = statSync(stateDir);
    chownSync(path, owner.uid, owner.gid);
  } catch {
    // Non-root test/temp directories are already owned by the caller.
  }
}

function copyIfMissing(source, target, moved) {
  if (!source || !existsSync(source) || existsSync(target)) return false;
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  cpSync(source, target, { recursive: true, preserveTimestamps: true });
  moved.push({ source, target });
  return true;
}

export function migrateLegacy({ config, dryRun = false }) {
  const registryFile = config.legacyUsersFile;
  const summary = {
    registryFile,
    accountsFile: config.accountsFile,
    imported: 0,
    existing: 0,
    copied: [],
  };
  if (!existsSync(registryFile)) return summary;
  const registry = loadRegistry(registryFile);
  const legacyUsers = Object.values(registry.users || {});
  if (legacyUsers.length === 0) return summary;
  if (dryRun) {
    summary.imported = legacyUsers.length;
    return summary;
  }
  const stateDir = config.stateDir;
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  mkdirSync(dirname(config.accountsFile), { recursive: true, mode: 0o700 });
  mkdirSync(config.runtimeEnvDir, { recursive: true, mode: 0o700 });
  chownLikeState(config.runtimeEnvDir, stateDir);
  const store = createAccountStore({ file: config.accountsFile });
  try {
    for (const user of legacyUsers) {
      const result = store.importLegacy(user);
      if (result.imported) summary.imported += 1;
      else summary.existing += 1;
      const legacyHome = user.home || join(config.legacyHomeRoot, user.id);
      const targetRoot = join(config.privateStateRoot, `rhobuilder-instance-${user.id}`);
      const moved = [];
      copyIfMissing(join(legacyHome, ".dsh"), join(targetRoot, ".dsh"), moved);
      copyIfMissing(
        user.workspace || join(legacyHome, "rhobuilder-workspace"),
        join(targetRoot, "workspace"),
        moved,
      );
      copyIfMissing(
        user.stateDir || join(config.stateDir, "users", user.id),
        join(targetRoot, "legacy-state"),
        moved,
      );
      for (const entry of moved) summary.copied.push(entry);
    }
  } finally {
    store.close();
  }
  chownLikeState(config.accountsFile, stateDir);
  if (existsSync(`${config.accountsFile}-journal`)) {
    chownLikeState(`${config.accountsFile}-journal`, stateDir);
  }
  const backup = `${registryFile}.pre-open-signup.bak`;
  if (!existsSync(backup)) {
    writeFileSync(backup, readFileSync(registryFile), { mode: 0o600 });
    chownLikeState(backup, stateDir);
  }
  return summary;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  try {
    const args = process.argv.slice(2);
    const configIndex = args.indexOf("--config");
    if (configIndex < 0 || !args[configIndex + 1]) {
      throw new Error("usage: migrate.mjs --config <public.json> [--dry-run]");
    }
    const raw = JSON.parse(readFileSync(args[configIndex + 1], "utf8"));
    const config = normalizeConfig(raw);
    const result = migrateLegacy({
      config,
      dryRun: args.includes("--dry-run"),
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(`rhobuilder-public-migrate: ${error.message}`);
    process.exit(2);
  }
}
