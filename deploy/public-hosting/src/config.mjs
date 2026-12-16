// Public-hosting configuration. Secrets are read from 0600 files (or an injected value
// in tests); they are never written to the registry, logs or the browser.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const PROVIDER_DEFAULTS = {
  github: {
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    userUrl: "https://api.github.com/user",
    emailsUrl: "https://api.github.com/user/emails",
    scopes: ["read:user", "user:email"],
  },
  google: {
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    userUrl: "https://openidconnect.googleapis.com/v1/userinfo",
    scopes: ["openid", "email", "profile"],
  },
};

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

function secretValue(raw, inlineKey, fileKey) {
  if (typeof raw[inlineKey] === "string" && raw[inlineKey].length > 0) {
    return raw[inlineKey];
  }
  const file = raw[fileKey];
  if (typeof file === "string" && file.length > 0) {
    return readFileSync(file, "utf8").trim();
  }
  throw new Error(`public config: missing ${fileKey} or ${inlineKey}`);
}

function positiveNumber(value, fallback, name) {
  if (value === undefined || value === null) return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw new Error(`public config: ${name} must be a positive number`);
  }
  return number;
}

function stringList(value, name) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new Error(`public config: ${name} must be an array`);
  }
  const items = [];
  for (const item of value) {
    if (typeof item !== "string") {
      throw new Error(`public config: ${name} entries must be strings`);
    }
    const text = item.trim();
    if (text) items.push(text);
  }
  return items;
}

function parseAdminEmails(value) {
  const emails = stringList(value, "adminEmails").map((item) => item.toLowerCase());
  for (const email of emails) {
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
      throw new Error("public config: adminEmails entries must be email addresses");
    }
  }
  return [...new Set(emails)];
}

function parseAdminSubjects(value) {
  const subjects = stringList(value, "adminSubjects").map((item) => {
    const index = item.indexOf(":");
    const provider = index > 0 ? item.slice(0, index).toLowerCase() : "";
    const subject = index > 0 ? item.slice(index + 1) : "";
    if (
      !["github", "google"].includes(provider) ||
      !subject ||
      /\s/.test(subject)
    ) {
      throw new Error(
        "public config: adminSubjects entries must be provider:subject for github or google",
      );
    }
    return `${provider}:${subject}`;
  });
  return [...new Set(subjects)];
}

function parseStartingInterstitial(value) {
  if (value === undefined || value === null) return true;
  if (typeof value !== "boolean") {
    throw new Error("public config: startingInterstitial must be a boolean");
  }
  return value;
}

function parseListen(value) {
  const text = String(value || "127.0.0.1:3090").trim();
  const index = text.lastIndexOf(":");
  if (index <= 0) throw new Error("public config: listen must be host:port");
  const host = text.slice(0, index).replace(/^\[|\]$/g, "");
  const port = Number(text.slice(index + 1));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("public config: listen port is invalid");
  }
  if (!LOOPBACK.has(host)) {
    throw new Error(
      "public config: listen must be loopback; bind the TLS proxy to the public interface",
    );
  }
  return { host, port };
}

export function normalizeConfig(raw, env = process.env) {
  if (!raw || typeof raw !== "object") throw new Error("public config: invalid object");
  let publicUrl;
  try {
    publicUrl = new URL(String(raw.publicUrl || ""));
  } catch {
    throw new Error("public config: publicUrl is missing or invalid");
  }
  if (publicUrl.protocol !== "http:" && publicUrl.protocol !== "https:") {
    throw new Error("public config: publicUrl must be http(s)");
  }
  if (publicUrl.username || publicUrl.password || publicUrl.search || publicUrl.hash) {
    throw new Error("public config: publicUrl must not carry credentials, query or hash");
  }
  if (publicUrl.pathname !== "/" && publicUrl.pathname !== "") {
    throw new Error("public config: publicUrl must be an origin without a path prefix");
  }
  const listen = parseListen(raw.listen);
  const sessionSecret = secretValue(raw, "sessionSecret", "sessionSecretFile");
  if (sessionSecret.length < 32) {
    throw new Error("public config: session secret must be at least 32 characters");
  }

  const oauth = {};
  for (const [name, defaults] of Object.entries(PROVIDER_DEFAULTS)) {
    const row = raw.oauth?.[name];
    if (!row || typeof row !== "object" || !row.clientId) continue;
    const clientSecret = secretValue(row, "clientSecret", "clientSecretFile");
    oauth[name] = {
      name,
      clientId: String(row.clientId),
      clientSecret,
      authorizeUrl: String(row.authorizeUrl || defaults.authorizeUrl),
      tokenUrl: String(row.tokenUrl || defaults.tokenUrl),
      userUrl: String(row.userUrl || defaults.userUrl),
      emailsUrl: row.emailsUrl
        ? String(row.emailsUrl)
        : defaults.emailsUrl,
      scopes: Array.isArray(row.scopes) ? row.scopes.map(String) : defaults.scopes,
      redirectUri: `${publicUrl.origin}/oauth/${name}/callback`,
    };
  }
  if (Object.keys(oauth).length === 0) {
    throw new Error("public config: configure at least one OAuth provider");
  }

  const portRange = Array.isArray(raw.portRange) ? raw.portRange.map(Number) : [32000, 32999];
  if (
    portRange.length !== 2 ||
    !portRange.every((value) => Number.isInteger(value) && value > 1024 && value < 65536) ||
    portRange[0] >= portRange[1]
  ) {
    throw new Error("public config: portRange must be [start, end]");
  }
  const allowedDomains = (Array.isArray(raw.allowedDomains) ? raw.allowedDomains : [])
    .map((value) => String(value).trim().toLowerCase())
    .filter(Boolean);
  const stateDir = String(raw.stateDir || "/var/lib/rhobuilder-public");

  return {
    publicUrl,
    origin: publicUrl.origin,
    authority: publicUrl.host,
    secureCookies: publicUrl.protocol === "https:",
    listen,
    stateDir,
    accountsFile: String(raw.accountsFile || join(stateDir, "accounts.sqlite3")),
    runtimeEnvDir: String(
      raw.instance?.runtimeEnvDir || join(stateDir, "accounts"),
    ),
    privateStateRoot: String(raw.instance?.privateStateRoot || "/var/lib/private"),
    legacyUsersFile: String(raw.usersFile || join(stateDir, "users.json")),
    legacyHomeRoot: String(raw.homeRoot || "/home"),
    sessionSecret,
    sessionTtlMs:
      positiveNumber(raw.sessionTtlHours, 168, "sessionTtlHours") * 60 * 60 * 1000,
    oauthStateTtlMs: 10 * 60 * 1000,
    idleMinutes: positiveNumber(raw.idleMinutes, 30, "idleMinutes"),
    portRange,
    maxActive: positiveNumber(raw.maxActive, 10, "maxActive"),
    startTimeoutMs: positiveNumber(raw.startTimeoutMs, 30000, "startTimeoutMs"),
    pollMs: positiveNumber(raw.pollMs, 100, "pollMs"),
    maxActiveEvict: raw.maxActiveEvict !== false,
    maxBodyBytes: positiveNumber(raw.maxBodyBytes, 8 * 1024 * 1024, "maxBodyBytes"),
    loginRateLimit: positiveNumber(raw.loginRateLimit, 30, "loginRateLimit"),
    loginRateWindowMs: positiveNumber(raw.loginRateWindowMs, 60_000, "loginRateWindowMs"),
    allowedDomains,
    startingInterstitial: parseStartingInterstitial(raw.startingInterstitial),
    adminEmails: parseAdminEmails(raw.adminEmails),
    adminSubjects: parseAdminSubjects(raw.adminSubjects),
    oauth,
    instance: {
      helperCommand: Array.isArray(raw.instance?.helper)
        ? raw.instance.helper.map(String)
        : [
            String(
              raw.instance?.helper || "/usr/local/libexec/rhobuilder-instancectl",
            ),
          ],
      command: Array.isArray(raw.instance?.command)
        ? raw.instance.command.map(String)
        : null,
      helperTimeoutMs: positiveNumber(
        raw.instance?.helperTimeoutMs,
        20_000,
        "instance.helperTimeoutMs",
      ),
    },
    trustedProxy: raw.trustedProxy !== false,
  };
}

export function loadConfig(path, env = process.env) {
  const raw = JSON.parse(readFileSync(path, "utf8"));
  return normalizeConfig(raw, env);
}

export function checkSecretFiles(paths) {
  const problems = [];
  for (const [label, path] of paths) {
    if (!path) continue;
    try {
      const info = statSync(path);
      if ((info.mode & 0o077) !== 0) {
        problems.push(`${label} ${path} is mode ${(info.mode & 0o777).toString(8)}; use 0600`);
      }
    } catch (error) {
      problems.push(`${label} ${path} cannot be read: ${error.message}`);
    }
  }
  return problems;
}
