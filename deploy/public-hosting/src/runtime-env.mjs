// Non-secret per-account runtime configuration for the systemd instance unit. The control
// plane writes this file; it contains no provider keys, wallet data, or secrets. OAuth
// display text is sanitized because systemd parses this as an EnvironmentFile.
import { chmodSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { validateAccountId } from "./accounts.mjs";

export function sanitizeRuntimeLabel(value) {
  return (
    String(value || "")
      .replace(/[^A-Za-z0-9@._+-]/g, "_")
      .slice(0, 128) || "account"
  );
}

export function runtimeEnvPath(config, id) {
  validateAccountId(id);
  return join(config.runtimeEnvDir, `${id}.env`);
}

export function runtimeEnvText(account, config) {
  return [
    `# rhobuilder public account ${account.id}`,
    `RHOBUILDER_PORT=${account.port}`,
    `RHOBUILDER_PUBLIC_URL=${config.origin}`,
    `RHOBUILDER_TRUSTED_HOST=${config.authority}`,
    `RHOBUILDER_IDLE_MINUTES=${config.idleMinutes}`,
    `RHOBUILDER_PUBLIC_USER=${sanitizeRuntimeLabel(account.email || account.displayName)}`,
    "",
  ].join("\n");
}

export function writeRuntimeEnv(account, config) {
  const path = runtimeEnvPath(config, account.id);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, runtimeEnvText(account, config), { mode: 0o600 });
  chmodSync(temporary, 0o600);
  renameSync(temporary, path);
  return path;
}
