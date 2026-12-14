// Per-user registry for public hosting. The registry maps an OAuth identity to an isolated
// Unix account, loopback port and private state directories. It holds no secrets.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

export const USER_ID = /^[a-z_][a-z0-9_-]{0,31}$/;
export const SCHEMA = "rhobuilder.public-users/v1";

export function validateUserId(id) {
  if (typeof id !== "string" || !USER_ID.test(id)) {
    throw new Error(
      "user id must be a lowercase Unix username (letters, digits, _ or -, max 32)",
    );
  }
  return id;
}

export function emptyRegistry() {
  return { schema: SCHEMA, users: {}, epochs: {} };
}

// @state:SM-IDENT-001
export function userEpoch(registry, id) {
  if (Number.isInteger(registry?.epochs?.[id])) return registry.epochs[id];
  const record = registry?.users?.[id];
  return Number.isInteger(record?.epoch) ? record.epoch : 0;
}

export function loadRegistry(file) {
  if (!existsSync(file)) return emptyRegistry();
  const parsed = JSON.parse(readFileSync(file, "utf8"));
  if (!parsed || parsed.schema !== SCHEMA || typeof parsed.users !== "object") {
    throw new Error(`public registry ${file} has an unexpected schema`);
  }
  if (!parsed.epochs || typeof parsed.epochs !== "object") parsed.epochs = {};
  return parsed;
}

// @state:SM-STORE-001
export function saveRegistry(file, registry) {
  const directory = dirname(file);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o600 });
  chmodSync(temporary, 0o600);
  renameSync(temporary, file);
  return registry;
}

export function allocatePort(registry, [start, end]) {
  const used = new Set(
    Object.values(registry.users)
      .map((user) => Number(user.port))
      .filter(Number.isInteger),
  );
  for (let port = start; port <= end; port += 1) {
    if (!used.has(port)) return port;
  }
  throw new Error("no free instance port in the configured range");
}

export function validateUserRecord(record) {
  validateUserId(record.id);
  if (typeof record.email !== "string" || !record.email.includes("@")) {
    throw new Error("user email is required");
  }
  if (!["github", "google"].includes(record.provider)) {
    throw new Error("user provider must be github or google");
  }
  if (!Number.isInteger(record.port) || record.port < 1024 || record.port > 65535) {
    throw new Error("user port is invalid");
  }
  for (const field of ["home", "workspace", "stateDir"]) {
    if (typeof record[field] !== "string" || !record[field].startsWith("/")) {
      throw new Error(`user ${field} must be an absolute path`);
    }
  }
  if (record.enabled === false) return record;
  return record;
}

export function addUser(registry, record) {
  validateUserRecord(record);
  if (registry.users[record.id]) {
    throw new Error(`user ${record.id} already exists`);
  }
  const email = record.email.toLowerCase();
  for (const user of Object.values(registry.users)) {
    if (user.email.toLowerCase() === email && user.provider === record.provider) {
      throw new Error(`${record.provider}:${email} is already registered`);
    }
  }
  registry.epochs = registry.epochs || {};
  const epoch = (Number.isInteger(registry.epochs[record.id]) ? registry.epochs[record.id] : 0) + 1;
  registry.epochs[record.id] = epoch;
  registry.users[record.id] = {
    ...record,
    email,
    enabled: record.enabled !== false,
    epoch,
  };
  return registry.users[record.id];
}

export function revokeEpoch(registry, id) {
  registry.epochs = registry.epochs || {};
  const epoch = (Number.isInteger(registry.epochs[id]) ? registry.epochs[id] : 0) + 1;
  registry.epochs[id] = epoch;
  if (registry.users[id]) registry.users[id].epoch = epoch;
  return epoch;
}

export function findIdentity(
  registry,
  { provider, subject, email, emailVerified, allowedDomains = [] },
) {
  if (!emailVerified) return { user: null, reason: "email_not_verified" };
  const normalized = String(email || "").trim().toLowerCase();
  if (!normalized) return { user: null, reason: "email_missing" };
  if (allowedDomains.length > 0) {
    const domain = normalized.slice(normalized.lastIndexOf("@") + 1);
    if (!allowedDomains.includes(domain)) {
      return { user: null, reason: "domain_not_allowed" };
    }
  }
  for (const user of Object.values(registry.users)) {
    if (user.enabled === false) continue;
    if (user.provider !== provider) continue;
    if (String(user.email).toLowerCase() !== normalized) continue;
    if (user.subject && String(user.subject) !== String(subject)) continue;
    return { user, bindSubject: !user.subject };
  }
  return { user: null, reason: "not_invited" };
}

export function createRegistryStore(file) {
  let cached = null;
  let cachedMtime = -1;
  function current() {
    try {
      const mtime = statSync(file).mtimeMs;
      if (!cached || mtime !== cachedMtime) {
        cached = loadRegistry(file);
        cachedMtime = mtime;
      }
    } catch {
      if (!cached) cached = emptyRegistry();
    }
    return cached;
  }
  return {
    get() {
      return current();
    },
    reload() {
      cached = loadRegistry(file);
      cachedMtime = statSync(file).mtimeMs;
      return cached;
    },
    update(mutator) {
      const registry = loadRegistry(file);
      const result = mutator(registry);
      saveRegistry(file, registry);
      cached = registry;
      cachedMtime = statSync(file).mtimeMs;
      return result;
    },
    file,
  };
}

export function instanceHome(stateDir, id) {
  return join(stateDir, "users", id);
}
