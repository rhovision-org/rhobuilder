// Pre-start validation for the public control plane. Never prints secret values.
import { readFileSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { normalizeConfig } from "./config.mjs";

function secretFiles(raw) {
  const out = [];
  if (raw?.sessionSecretFile) {
    out.push({ label: "session secret", path: String(raw.sessionSecretFile) });
  }
  for (const [name, row] of Object.entries(raw?.oauth || {})) {
    if (row?.clientSecretFile) {
      out.push({
        label: `${name} client secret`,
        path: String(row.clientSecretFile),
      });
    }
  }
  return out;
}

function hasInlineSecret(raw) {
  if (raw?.sessionSecret) return true;
  for (const row of Object.values(raw?.oauth || {})) {
    if (row?.clientSecret) return true;
  }
  return false;
}

export function checkLaunchConfig(path, env = process.env) {
  const problems = [];
  let raw;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    return {
      ok: false,
      problems: [`cannot read config ${path}: ${error.message}`],
      summary: null,
    };
  }
  for (const item of secretFiles(raw)) {
    try {
      const mode = statSync(item.path).mode & 0o777;
      if ((mode & 0o077) !== 0) {
        problems.push(`${item.label} ${item.path} is mode ${mode.toString(8)}; use 0600`);
      }
    } catch (error) {
      problems.push(`${item.label} ${item.path} cannot be read: ${error.message}`);
    }
  }
  if (hasInlineSecret(raw)) {
    try {
      const mode = statSync(path).mode & 0o777;
      if ((mode & 0o077) !== 0) {
        problems.push(
          `config ${path} carries inline secrets and is mode ${mode.toString(8)}; use 0600 or secret files`,
        );
      }
    } catch (error) {
      problems.push(`cannot stat config ${path}: ${error.message}`);
    }
  }
  let config;
  try {
    config = normalizeConfig(raw, env);
  } catch (error) {
    problems.push(error.message);
  }
  if (config) {
    if (config.publicUrl.protocol !== "https:" && env.RHOBUILDER_PUBLIC_ALLOW_HTTP !== "1") {
      problems.push(
        "publicUrl must be https on a public server (set RHOBUILDER_PUBLIC_ALLOW_HTTP=1 for local testing)",
      );
    }
  }
  return {
    ok: problems.length === 0,
    problems,
    summary: config
      ? {
          environment: "public",
          publicUrl: config.origin,
          listen: `${config.listen.host}:${config.listen.port}`,
          providers: Object.keys(config.oauth),
          accountsFile: config.accountsFile,
          runtimeEnvDir: config.runtimeEnvDir,
          idleMinutes: config.idleMinutes,
          maxActive: config.maxActive,
          startingInterstitial: config.startingInterstitial,
          adminEmails: config.adminEmails.length,
          adminSubjects: config.adminSubjects.length,
        }
      : null,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const index = process.argv.indexOf("--config");
  const path = index >= 0 ? process.argv[index + 1] : "";
  if (!path) {
    console.error("rhobuilder-public: --config <path> is required");
    process.exit(2);
  }
  const result = checkLaunchConfig(path);
  console.log(JSON.stringify({ schema: "rhobuilder.public-check/v1", ...result }, null, 2));
  process.exit(result.ok ? 0 : 1);
}
