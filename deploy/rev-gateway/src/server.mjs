// REV gateway: wallet challenge, live REV balance, per-REV DSH tenant, and a
// user-signed registry-slot vault.  The broker holds no user signing key.

import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import net from "node:net";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import httpProxy from "http-proxy";
import * as W from "./wallet-core.mjs";
import { tenantLifecycleEnv } from "./session-env.mjs";
import {
  clientIp as clientIpOf,
  rateLimit,
  sameOrigin as sameOriginOf,
} from "./limits.mjs";

const execFileP = promisify(execFile);
const GATEWAY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = path.join(GATEWAY, "public");

const env = process.env;
const PORT = Number(env.PORT || 3090);
const HOST = env.HOST || "127.0.0.1";
const PUBLIC_HOST = (env.PUBLIC_HOST || "build.rholo.org").toLowerCase();
const TENANT_DOMAIN = (env.TENANT_DOMAIN || PUBLIC_HOST).toLowerCase();
const NETWORKS_FILE = env.NETWORKS_FILE || path.join(GATEWAY, "networks.json");
const STATE_DIR = env.STATE_DIR || "/var/lib/rhobuilder-broker";
const TENANT_ENV_DIR = env.TENANT_ENV_DIR || "/etc/rhobuilder/tenants";
const TENANT_STATE_ROOT =
  env.TENANT_STATE_ROOT || "/var/lib/private/rhobuilder-tenants";
const SESSION_SECRET = env.SESSION_SECRET || "";
const MIN_BALANCE_DROPS = Number(env.MIN_BALANCE_DROPS || "1");
const MAX_ACTIVE = Number(env.MAX_ACTIVE || "3");
const IDLE_MINUTES = Number(env.IDLE_MINUTES || "30");
const PHLO_LIMIT = Number(env.PHLO_LIMIT || "2000000");
const VAULT_FILE_MAX = Number(env.VAULT_FILE_MAX || "65536");
const VAULT_TOTAL_MAX = Number(env.VAULT_TOTAL_MAX || "262144");
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const TENANT_PORT_START = Number(env.TENANT_PORT_START || "32000");
const FAUCET_COOLDOWN_MS = Number(env.FAUCET_COOLDOWN_MS || 10 * 60 * 1000);
const FAUCET_IP_LIMIT = Number(env.FAUCET_IP_LIMIT || 10);
const FAUCET_IP_WINDOW_MS = Number(env.FAUCET_IP_WINDOW_MS || 60 * 60 * 1000);
const FAUCET_GRANT_TTL_MS = Number(env.FAUCET_GRANT_TTL_MS || 30 * 60 * 1000);
const FAUCET_STATUS_TIMEOUT_MS = Number(env.FAUCET_STATUS_TIMEOUT_MS || 5000);
const FAUCET_MAX_WAITERS = Number(env.FAUCET_MAX_WAITERS || "16");
const FAUCET_WAIT_MS = Number(env.FAUCET_WAIT_MS || "75000");
const FAUCET_POLL_MS = Number(env.FAUCET_POLL_MS || "1000");
const TRUSTED_PROXY = (env.TRUSTED_PROXY || "loopback").toLowerCase();
const BALANCE_IP_LIMIT = Number(env.BALANCE_IP_LIMIT || "60");
const BALANCE_IP_WINDOW_MS = Number(env.BALANCE_IP_WINDOW_MS || "60000");
const BALANCE_CACHE_MS = Number(env.BALANCE_CACHE_MS || "3000");
const BALANCE_MAX_INFLIGHT = Number(env.BALANCE_MAX_INFLIGHT || "8");
const EXPLORE_TIMEOUT_MS = Number(env.EXPLORE_TIMEOUT_MS || "8000");

if (!/^[0-9a-f]{64}$/i.test(SESSION_SECRET)) {
  console.error("rev-gateway: SESSION_SECRET must be 64 hex characters");
  process.exit(1);
}

const networks = loadNetworks();
const tenants = loadTenants();
const challenges = new Map();
const sessions = new Map();
const prepared = new Map();
const wsByTenant = new Map();
const faucetGrants = new Map();
const faucetCooldowns = new Map();
const faucetIpHits = new Map();
const faucetInflight = new Set();
const balanceHits = new Map();
const balanceCache = new Map();
let faucetWaiters = 0;
let balanceInflight = 0;

function loadNetworks() {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(NETWORKS_FILE, "utf8"));
  } catch (error) {
    console.error(`rev-gateway: cannot read ${NETWORKS_FILE}: ${error.message}`);
    process.exit(1);
  }
  const out = {};
  for (const [id, value] of Object.entries(raw)) {
    if (!/^[a-z0-9-]{2,24}$/.test(id)) continue;
    if (!value || typeof value.url !== "string") continue;
    out[id] = {
      id,
      label: String(value.label || id),
      url: value.url.replace(/\/+$/, ""),
      exploreUrl: value.exploreUrl ? String(value.exploreUrl).replace(/\/+$/, "") : undefined,
      deployUrl: value.deployUrl ? String(value.deployUrl).replace(/\/+$/, "") : undefined,
      shard: String(value.shard || ""),
      writable: value.writable !== false,
      faucet:
        value.writable !== false && value.faucet && typeof value.faucet.url === "string"
          ? {
              url: String(value.faucet.url).replace(/\/+$/, ""),
              amount: Number(value.faucet.amount) || 0,
            }
          : undefined,
    };
  }
  if (!Object.keys(out).length) {
    console.error("rev-gateway: no usable networks");
    process.exit(1);
  }
  return out;
}

function loadTenants() {
  fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  const file = path.join(STATE_DIR, "tenants.json");
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveTenants() {
  const file = path.join(STATE_DIR, "tenants.json");
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(tenants, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(temp, file);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const randomHex = (n = 32) => crypto.randomBytes(n).toString("hex");
const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

function hostOf(req) {
  return String(req.headers.host || "").split(":")[0].toLowerCase();
}

function json(res, status, value, headers = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers,
  });
  res.end(body);
}

function text(res, status, value, type = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(value);
}

async function readBody(req, limit = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("request body too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readJson(req, limit) {
  const body = await readBody(req, limit);
  if (!body) return {};
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("invalid JSON body");
  }
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function signSessionId(id) {
  return crypto.createHmac("sha256", SESSION_SECRET).update(id).digest("hex");
}

function setSessionCookie(res, id) {
  const value = `${id}.${signSessionId(id)}`;
  res.setHeader(
    "Set-Cookie",
    `rb_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400`,
  );
}

function clearSessionCookie(res) {
  res.setHeader(
    "Set-Cookie",
    "rb_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
  );
}

function sessionFrom(req) {
  const raw = parseCookies(req).rb_session;
  if (!raw) return null;
  const dot = raw.lastIndexOf(".");
  if (dot < 0) return null;
  const id = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!/^[0-9a-f]{64}$/.test(id) || !/^[0-9a-f]{64}$/.test(sig)) return null;
  const expected = signSessionId(id);
  if (!crypto.timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expected, "hex"))) return null;
  const s = sessions.get(id);
  if (!s || Date.now() - s.createdAt > SESSION_TTL_MS) {
    sessions.delete(id);
    return null;
  }
  s.lastSeen = Date.now();
  return s;
}

function requireSession(req, res) {
  const s = sessionFrom(req);
  if (!s) {
    json(res, 401, { ok: false, error: "sign in with a REV key first" });
    return null;
  }
  return s;
}

function sameOrigin(req, options = {}) {
  return sameOriginOf(req, { publicHost: PUBLIC_HOST, ...options });
}

async function nodeStatus(network) {
  const res = await fetch(`${network.url}/api/v1/status`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error(`node status HTTP ${res.status}`);
  const status = await res.json();
  return status;
}

async function explore(network, term) {
  const res = await fetch(`${network.exploreUrl || network.url}/api/explore-deploy`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(term),
    signal: AbortSignal.timeout(EXPLORE_TIMEOUT_MS),
  });
  const raw = await res.text();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(raw.slice(0, 200) || `explore HTTP ${res.status}`);
  }
  if (typeof data === "string") throw new Error(data);
  if (!res.ok) throw new Error(`explore HTTP ${res.status}`);
  return data;
}

function exprValue(expr) {
  if (expr == null) return null;
  if (typeof expr !== "object") return expr;
  if ("ExprInt" in expr) return Number(expr.ExprInt?.data ?? expr.ExprInt);
  if ("ExprString" in expr) return String(expr.ExprString?.data ?? expr.ExprString);
  if ("ExprBool" in expr) return Boolean(expr.ExprBool?.data ?? expr.ExprBool);
  if ("ExprTuple" in expr) return expr.ExprTuple.data.map(exprValue);
  return null;
}

async function balance(network, address) {
  const data = await explore(network, W.balanceTerm(address));
  const value = exprValue(data.expr?.[0]);
  if (!Number.isFinite(value)) throw new Error("the node did not answer with a REV balance");
  return value;
}

function faucetGrantKey(network, address) {
  return `${network.id}\u0000${address}`;
}

function clientIp(req) {
  return clientIpOf(req, { trustedProxy: TRUSTED_PROXY });
}

async function faucetDeployStatus(network, deployId) {
  try {
    const res = await fetch(`${network.url}/api/v1/deploy-status/${encodeURIComponent(deployId)}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(FAUCET_STATUS_TIMEOUT_MS),
    });
    if (!res.ok) return { state: "pending" };
    const data = await res.json();
    if (data?.ProcessedWithSuccess) {
      return { state: "success", blockNumber: data.ProcessedWithSuccess.block?.blockNumber ?? null };
    }
    if (data?.ProcessedWithError || data?.Rejected) {
      return { state: "error", reason: JSON.stringify(data).slice(0, 300) };
    }
    return { state: "pending" };
  } catch {
    return { state: "pending" };
  }
}

async function submitFaucet(network, address) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(network.faucet.url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ address }),
      signal: controller.signal,
    });
    const raw = await res.text();
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error(raw.slice(0, 200) || `faucet HTTP ${res.status}`);
    }
    if (!res.ok) throw new Error(data?.error || `faucet HTTP ${res.status}`);
    if (data?.deployError) throw new Error(String(data.deployError));
    const deployId = String(data?.deployId || "");
    if (!deployId) throw new Error("faucet returned no deploy id");
    const amount = Number(data?.amount) || network.faucet.amount || 0;
    return { deployId, amount };
  } finally {
    clearTimeout(timeout);
  }
}

async function waitFaucet(network, deployId, amount, timeoutMs = FAUCET_WAIT_MS) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const status = await faucetDeployStatus(network, deployId);
    if (status.state === "success") {
      return { deployId, amount, status: "success", blockNumber: status.blockNumber };
    }
    if (status.state === "error") throw new Error(`faucet deploy failed: ${status.reason}`);
    await sleep(FAUCET_POLL_MS);
  }
  return { deployId, amount, status: "pending" };
}

async function requestFaucet(network, address, { wait = true } = {}) {
  const accepted = await submitFaucet(network, address);
  if (!wait) return { ...accepted, status: "accepted" };
  return waitFaucet(network, accepted.deployId, accepted.amount);
}

setInterval(() => {
  const now = Date.now();
  for (const [key, grant] of faucetGrants) {
    if (!grant || grant.expires <= now) faucetGrants.delete(key);
  }
  for (const [key, at] of faucetCooldowns) {
    if (now - at > FAUCET_COOLDOWN_MS) faucetCooldowns.delete(key);
  }
  for (const [ip, hits] of faucetIpHits) {
    const recent = hits.filter((at) => now - at < FAUCET_IP_WINDOW_MS);
    if (recent.length) faucetIpHits.set(ip, recent);
    else faucetIpHits.delete(ip);
  }
  for (const [ip, hits] of balanceHits) {
    const recent = hits.filter((at) => now - at < BALANCE_IP_WINDOW_MS);
    if (recent.length) balanceHits.set(ip, recent);
    else balanceHits.delete(ip);
  }
  for (const [key, entry] of balanceCache) {
    if (!entry || now - entry.at > BALANCE_CACHE_MS * 4) balanceCache.delete(key);
  }
}, 60_000).unref();

async function registryRead(network, uri) {
  const data = await explore(network, W.registryReadTerm(uri));
  const value = exprValue(data.expr?.[0]);
  if (!Array.isArray(value) || value.length !== 2) return { nonce: 0, valueBase64: null };
  return { nonce: Number(value[0]), valueBase64: String(value[1]) };
}

async function registryAtBlock(network, uri, blockHash) {
  const bases = [...new Set([network.exploreUrl, network.url].filter(Boolean))];
  const body = JSON.stringify({
    term: W.registryReadTerm(uri),
    blockHash,
    usePreStateHash: false,
  });
  for (const base of bases) {
    for (const suffix of [
      "/api/v1/explore-deploy-by-block-hash",
      "/api/explore-deploy-by-block-hash",
    ]) {
      const res = await fetch(base + suffix, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      if (res.status === 404) continue;
      const raw = await res.text();
      if (/Can not find block/i.test(raw)) return null;
      if (/execution budget exhausted/i.test(raw)) continue;
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        throw new Error(raw.slice(0, 200) || `block read HTTP ${res.status}`);
      }
      if (typeof data === "string") throw new Error(data);
      const value = exprValue(data.expr?.[0]);
      if (Array.isArray(value) && value.length === 2) {
        return { nonce: Number(value[0]), valueBase64: String(value[1]) };
      }
      return null;
    }
  }
  return null;
}
async function submitDeploy(network, deployData, deployer, signature) {
  const res = await fetch(`${network.deployUrl || network.url}/api/deploy`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      data: deployData,
      deployer,
      signature,
      sigAlgorithm: "secp256k1",
    }),
  });
  const raw = await res.text();
  if (!res.ok || !/success/i.test(raw)) {
    throw new Error(`deploy refused: ${raw.slice(0, 300)}`);
  }
  for (let i = 0; i < 60; i++) {
    for (const suffix of [`/api/v1/deploy-status/${signature}`, `/api/deploy-status/${signature}`]) {
      const statusRes = await fetch(`${network.url}${suffix}`, {
        headers: { accept: "application/json" },
      });
      if (statusRes.status === 404) continue;
      if (!statusRes.ok) continue;
      const status = await statusRes.json();
      if (status?.ProcessedWithSuccess) return status.ProcessedWithSuccess;
      if (status?.ProcessedWithError) {
        throw new Error(
          `deploy failed: ${status.ProcessedWithError.deployError || "processed with error"}`,
        );
      }
    }
    await sleep(1000);
  }
  throw new Error("deploy did not finalize within 60s");
}

function tenantIdFor(network, address) {
  return sha256(`${network.id}:${address}`).slice(0, 12);
}

async function systemctl(args) {
  try {
    return await execFileP("/usr/bin/systemctl", args, { timeout: 30000 });
  } catch (error) {
    const detail = String(error.stderr || error.message || "").trim();
    throw new Error(`systemctl ${args.join(" ")} failed: ${detail.slice(0, 300)}`);
  }
}

async function isActive(id) {
  try {
    await systemctl(["is-active", "--quiet", `rhobuilder-tenant@${id}.service`]);
    return true;
  } catch {
    return false;
  }
}

function tenantUnit(id) {
  return `rhobuilder-tenant@${id}.service`;
}

function allocatePort() {
  const used = new Set(Object.values(tenants).map((t) => Number(t.port)).filter(Number.isFinite));
  for (let port = TENANT_PORT_START; port < TENANT_PORT_START + 1000; port++) {
    if (!used.has(port)) return port;
  }
  throw new Error("no tenant port available");
}

async function readTenantUrl(id) {
  const file = path.join(TENANT_STATE_ROOT, id, ".rhobuilder", "url");
  try {
    const value = (await fsp.readFile(file, "utf8")).trim();
    return value || null;
  } catch {
    return null;
  }
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port, timeout: 500 });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

async function activeTenantCount() {
  let count = 0;
  for (const record of Object.values(tenants)) {
    if (record.port && (await isActive(record.id))) count++;
  }
  return count;
}

async function stopOldest(excludeId) {
  const candidates = Object.values(tenants)
    .filter((t) => t.id !== excludeId && t.port)
    .sort((a, b) => (a.lastSeen || 0) - (b.lastSeen || 0));
  for (const candidate of candidates) {
    if ((wsByTenant.get(candidate.id) || 0) > 0) continue;
    if (!(await isActive(candidate.id))) continue;
    await systemctl(["stop", tenantUnit(candidate.id)]);
    console.log(`tenant ${candidate.id}: stopped for capacity`);
    return true;
  }
  return false;
}

function tenantEnvPath(id) {
  return path.join(TENANT_ENV_DIR, `${id}.env`);
}

async function writeTenantEnv(record, network) {
  await fsp.mkdir(TENANT_ENV_DIR, { recursive: true, mode: 0o700 });
  const exploreUrl = String(network.exploreUrl || network.url || "").replace(/\/+$/, "");
  const lines = [
    `RHOBUILDER_PORT=${record.port}`,
    `RHOBUILDER_TENANT_ADDRESS=${record.address}`,
    `RHOBUILDER_TENANT_NETWORK=${network.id}`,
    `RHOBUILDER_EXPLORE_URL=${exploreUrl}`,
    ...tenantLifecycleEnv({ publicHost: PUBLIC_HOST, idleMinutes: IDLE_MINUTES }),
  ];
  await fsp.writeFile(tenantEnvPath(record.id), `${lines.join("\n")}\n`, { mode: 0o600 });
}

async function ensureTenant({ address, publicKey, network }) {
  const id = tenantIdFor(network, address);
  let record = tenants[id];
  if (!record) {
    record = {
      id,
      address,
      publicKey,
      network: network.id,
      port: allocatePort(),
      createdAt: Date.now(),
      lastSeen: Date.now(),
    };
    tenants[id] = record;
    await writeTenantEnv(record, network);
    saveTenants();
    console.log(`tenant ${id}: created on port ${record.port}`);
  }
  record.lastSeen = Date.now();
  record.address = address;
  record.publicKey = publicKey;
  record.network = network.id;
  await writeTenantEnv(record, network);
  saveTenants();

  if (!(await isActive(id))) {
    const active = await activeTenantCount();
    if (active >= MAX_ACTIVE && !(await stopOldest(id))) {
      throw new Error("all studio slots are busy; try again shortly");
    }
    if (!fs.existsSync(tenantEnvPath(id))) {
      await writeTenantEnv(record, network);
    }
    // The launcher writes the token URL before DSH is listening. Drop the previous
    // process's URL so the wait below cannot accept a stale token and hand the user
    // a 502 while the new process is still starting.
    await fsp.rm(path.join(TENANT_STATE_ROOT, id, ".rhobuilder", "url"), { force: true });
    await systemctl(["start", tenantUnit(id)]);
    console.log(`tenant ${id}: started`);
  }

  let url = null;
  for (let i = 0; i < 80; i++) {
    url = await readTenantUrl(id);
    if (url && url.includes("token=") && (await portOpen(record.port))) break;
    await sleep(500);
  }
  if (!url) throw new Error("the studio started but did not publish a login URL");
  record.url = url;
  saveTenants();
  return { record, url };
}

function tenantFromHost(host) {
  if (!host.endsWith(`.${TENANT_DOMAIN}`)) return null;
  const id = host.slice(0, -(TENANT_DOMAIN.length + 1));
  if (!/^[0-9a-f]{12}$/.test(id)) return null;
  return tenants[id] || null;
}

function workspaceFor(record) {
  return path.join(TENANT_STATE_ROOT, record.id, "workspace");
}

function safeWorkspacePath(root, relative) {
  if (typeof relative !== "string" || !relative.trim()) throw new Error("a file path is required");
  if (relative.includes("\0") || relative.startsWith("/") || relative.includes("\\")) {
    throw new Error("invalid file path");
  }
  const resolved = path.resolve(root, relative);
  if (!resolved.startsWith(root + path.sep)) throw new Error("file path escapes the workspace");
  return resolved;
}

async function listWorkspaceFiles(root) {
  const out = [];
  async function walk(dir, depth) {
    if (depth > 4) return;
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (entry.isDirectory()) {
        await walk(full, depth + 1);
        continue;
      }
      if (!/\.(json|md|txt|rho|lean)$/i.test(entry.name)) continue;
      const stat = await fsp.stat(full);
      if (!stat.isFile() || stat.size > VAULT_FILE_MAX) continue;
      out.push({ path: rel, size: stat.size, updatedAt: stat.mtimeMs });
      if (out.length >= 200) return;
    }
  }
  await walk(root, 0);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

function parseVault(valueBase64) {
  if (!valueBase64) {
    return { format: "rhobuilder.vault/v1", files: {}, nonce: 0 };
  }
  let parsed;
  try {
    parsed = JSON.parse(W.utf8FromBase64(valueBase64));
  } catch {
    throw new Error("the registry value is not a rhobuilder vault");
  }
  if (!parsed || typeof parsed !== "object" || !parsed.files || typeof parsed.files !== "object") {
    throw new Error("this key's registry slot already holds a non-rhobuilder value; use a dedicated REV key");
  }
  return parsed;
}

async function vaultState(session) {
  const network = networks[session.network];
  if (!network) throw new Error("the session network is no longer configured");
  const registry = W.registryUriOfPublicKey(session.publicKey);
  const record = await registryRead(network, registry);
  const vault = parseVault(record.valueBase64);
  return { network, registry, nonce: record.nonce, valueBase64: record.valueBase64, vault };
}

function content(res, status, body, headers = {}) {
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "content-security-policy":
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    ...headers,
  });
  res.end(body);
}

async function serveStatic(res, name) {
  const file = path.join(PUBLIC, name);
  try {
    const body = await fsp.readFile(file);
    const type =
      name.endsWith(".js")
        ? "text/javascript; charset=utf-8"
        : name.endsWith(".css")
          ? "text/css; charset=utf-8"
          : "text/html; charset=utf-8";
    content(res, 200, body, { "content-type": type });
  } catch {
    text(res, 404, "not found");
  }
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;
  if (pathname === "/api/config" && req.method === "GET") {
    return json(res, 200, {
      publicHost: PUBLIC_HOST,
      networks: Object.values(networks).map(({ id, label, writable, faucet }) => ({
        id,
        label,
        writable,
        faucet: Boolean(faucet),
        faucetAmount: faucet?.amount || null,
      })),
    });
  }
  if (pathname === "/api/session" && req.method === "GET") {
    const s = sessionFrom(req);
    if (!s) return json(res, 200, { signedIn: false });
    return json(res, 200, {
      signedIn: true,
      address: s.address,
      network: s.network,
      tenantUrl: s.tenantUrl,
    });
  }
  if (pathname === "/api/balance" && req.method === "GET") {
    if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "origin refused" });
    const network = networks[String(url.searchParams.get("network") || "")];
    if (!network) return json(res, 400, { ok: false, error: "unknown network" });
    const address = String(url.searchParams.get("address") || "");
    if (!W.isRevAddress(address)) {
      return json(res, 400, { ok: false, error: "invalid REV address" });
    }
    const now = Date.now();
    const ip = clientIp(req);
    const allowance = rateLimit(balanceHits.get(ip), now, {
      windowMs: BALANCE_IP_WINDOW_MS,
      limit: BALANCE_IP_LIMIT,
    });
    if (!allowance.allowed) {
      return json(res, 429, {
        ok: false,
        error: "balance rate limit reached; try later",
        retryAfter: allowance.retryAfter,
      });
    }
    balanceHits.set(ip, allowance.hits);
    const cacheKey = `${network.id}::${address}`;
    const cached = balanceCache.get(cacheKey);
    if (cached && now - cached.at < BALANCE_CACHE_MS) {
      return json(res, 200, { ...cached.value, cached: true });
    }
    if (balanceInflight >= BALANCE_MAX_INFLIGHT) {
      return json(res, 503, {
        ok: false,
        error: "balance reads are busy; retry shortly",
        retryAfter: 2,
      });
    }
    balanceInflight += 1;
    try {
      const drops = await balance(network, address);
      const value = {
        ok: true,
        network: network.id,
        address,
        balanceDrops: drops,
        balanceRev: drops / 100_000_000,
      };
      balanceCache.set(cacheKey, { at: Date.now(), value });
      return json(res, 200, value);
    } catch (error) {
      return json(res, 502, { ok: false, error: `balance check failed: ${error.message}` });
    } finally {
      balanceInflight -= 1;
    }
  }
  if (pathname === "/api/faucet" && req.method === "POST") {
    if (!sameOrigin(req, { requireOrigin: true })) {
      return json(res, 403, { ok: false, error: "origin refused" });
    }
    let body;
    try {
      body = await readJson(req, 4096);
    } catch (error) {
      return json(res, 400, { ok: false, error: error.message });
    }
    const network = networks[String(body.network || "")];
    if (!network) return json(res, 400, { ok: false, error: "unknown network" });
    if (!network.faucet) {
      return json(res, 400, { ok: false, error: `${network.label} has no faucet configured` });
    }
    const address = String(body.address || "");
    if (!W.isRevAddress(address)) {
      return json(res, 400, { ok: false, error: "invalid REV address" });
    }
    const key = faucetGrantKey(network, address);
    if (faucetInflight.has(key)) {
      return json(res, 429, { ok: false, error: "a faucet request for this address is already in progress" });
    }
    const now = Date.now();
    const last = faucetCooldowns.get(key) || 0;
    if (now - last < FAUCET_COOLDOWN_MS) {
      const retryAfter = Math.ceil((FAUCET_COOLDOWN_MS - (now - last)) / 1000);
      return json(res, 429, {
        ok: false,
        error: `this address was funded recently; retry in ${retryAfter}s`,
        retryAfter,
      });
    }
    const ip = clientIp(req);
    const allowance = rateLimit(faucetIpHits.get(ip), now, {
      windowMs: FAUCET_IP_WINDOW_MS,
      limit: FAUCET_IP_LIMIT,
    });
    if (!allowance.allowed) {
      return json(res, 429, {
        ok: false,
        error: "faucet limit reached for this connection; try later",
        retryAfter: allowance.retryAfter,
      });
    }
    faucetIpHits.set(ip, allowance.hits);
    if (faucetWaiters >= FAUCET_MAX_WAITERS) {
      return json(res, 503, {
        ok: false,
        error: "the faucet is busy; retry shortly",
        retryAfter: 5,
      });
    }
    faucetInflight.add(key);
    faucetWaiters += 1;
    const wait = body.wait !== false;
    let handedOff = false;
    try {
      if (!wait) {
        const accepted = await requestFaucet(network, address, { wait: false });
        faucetCooldowns.set(key, Date.now());
        faucetGrants.set(key, {
          ...accepted,
          address,
          network: network.id,
          expires: Date.now() + FAUCET_GRANT_TTL_MS,
        });
        console.log(
          `faucet ${address.slice(0, 10)}… on ${network.id}: accepted ${accepted.deployId.slice(0, 12)}…`,
        );
        handedOff = true;
        void waitFaucet(network, accepted.deployId, accepted.amount)
          .then((grant) => {
            faucetGrants.set(key, {
              ...grant,
              address,
              network: network.id,
              expires: Date.now() + FAUCET_GRANT_TTL_MS,
            });
          })
          .catch((error) => {
            faucetGrants.delete(key);
            faucetCooldowns.delete(key);
            console.error(`faucet ${address.slice(0, 10)}… failed: ${error.message}`);
          })
          .finally(() => {
            faucetInflight.delete(key);
            faucetWaiters = Math.max(0, faucetWaiters - 1);
          });
        return json(res, 200, {
          ok: true,
          network: network.id,
          address,
          amount: accepted.amount,
          deployId: accepted.deployId,
          status: accepted.status,
        });
      }
      const grant = await requestFaucet(network, address);
      if (grant.status === "pending") {
        faucetCooldowns.set(key, Date.now());
        faucetGrants.set(key, {
          ...grant,
          address,
          network: network.id,
          expires: Date.now() + FAUCET_GRANT_TTL_MS,
        });
        return json(res, 202, {
          ok: true,
          network: network.id,
          address,
          amount: grant.amount,
          deployId: grant.deployId,
          status: "pending",
          retryAfter: Math.ceil(FAUCET_COOLDOWN_MS / 1000),
        });
      }
      faucetCooldowns.set(key, Date.now());
      faucetGrants.set(key, {
        ...grant,
        address,
        network: network.id,
        expires: Date.now() + FAUCET_GRANT_TTL_MS,
      });
      console.log(`faucet ${address.slice(0, 10)}… on ${network.id}: ${grant.deployId.slice(0, 12)}…`);
      return json(res, 200, {
        ok: true,
        network: network.id,
        address,
        amount: grant.amount,
        deployId: grant.deployId,
        status: grant.status,
        blockNumber: grant.blockNumber,
      });
    } catch (error) {
      return json(res, 502, { ok: false, error: `faucet failed: ${error.message}` });
    } finally {
      if (wait || !handedOff) {
        faucetInflight.delete(key);
        faucetWaiters = Math.max(0, faucetWaiters - 1);
      }
    }
  }
  if (pathname === "/api/challenge" && req.method === "POST") {
    const body = await readJson(req, 4096);
    const network = networks[body.network];
    if (!network) return json(res, 400, { ok: false, error: "unknown network" });
    const id = randomHex(16);
    const challenge = `rhobuilder login\nnetwork: ${network.id}\nnonce: ${randomHex(24)}\nissued: ${new Date().toISOString()}`;
    challenges.set(id, { challenge, network: network.id, expires: Date.now() + CHALLENGE_TTL_MS });
    return json(res, 200, { ok: true, id, challenge, network: network.id });
  }
  if (pathname === "/api/login" && req.method === "POST") {
    if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "origin refused" });
    const body = await readJson(req, 16 * 1024);
    const pending = challenges.get(String(body.id || ""));
    if (!pending || pending.expires < Date.now()) {
      return json(res, 400, { ok: false, error: "the challenge expired; try again" });
    }
    challenges.delete(String(body.id));
    if (pending.network !== body.network) {
      return json(res, 400, { ok: false, error: "challenge network mismatch" });
    }
    const publicKey = String(body.publicKey || "").toLowerCase();
    const signature = String(body.signature || "").toLowerCase();
    if (!/^04[0-9a-f]{128}$/.test(publicKey)) {
      return json(res, 400, { ok: false, error: "expected an uncompressed secp256k1 public key" });
    }
    let valid = false;
    try {
      valid = W.verifyChallenge(publicKey, pending.challenge, signature);
    } catch {
      valid = false;
    }
    if (!valid) return json(res, 401, { ok: false, error: "signature refused" });
    const network = networks[pending.network];
    const address = W.revAddressOfPublicKey(publicKey);
    let amount;
    try {
      amount = await balance(network, address);
    } catch (error) {
      return json(res, 502, { ok: false, error: `balance check failed: ${error.message}` });
    }
    let balanceSource = "rev";
    if (amount < MIN_BALANCE_DROPS) {
      const grant = faucetGrants.get(faucetGrantKey(network, address));
      if (!grant || grant.status !== "success" || grant.expires < Date.now()) {
        return json(res, 403, {
          ok: false,
          error: `this address has no spendable REV on ${network.label}`,
          address,
          balance: amount,
        });
      }
      amount = Math.max(amount, Number(grant.amount) || MIN_BALANCE_DROPS);
      balanceSource = "faucet";
    }
    let tenant;
    try {
      tenant = await ensureTenant({ address, publicKey, network });
    } catch (error) {
      return json(res, 503, { ok: false, error: error.message });
    }
    const id = randomHex(32);
    const session = {
      id,
      address,
      publicKey,
      network: network.id,
      tenantId: tenant.record.id,
      tenantUrl: tenant.url,
      createdAt: Date.now(),
      lastSeen: Date.now(),
    };
    sessions.set(id, session);
    setSessionCookie(res, id);
    console.log(`login ${address.slice(0, 10)}… on ${network.id} -> tenant ${tenant.record.id}`);
    return json(res, 200, {
      ok: true,
      address,
      network: network.id,
      balance: amount,
      balanceSource,
      tenantUrl: tenant.url,
    });
  }
  if (pathname === "/api/wallet" && req.method === "POST") {
    if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "origin refused" });
    const s = requireSession(req, res);
    if (!s) return;
    let body;
    try {
      body = await readJson(req, 64 * 1024);
    } catch (error) {
      return json(res, 400, { ok: false, error: error.message });
    }
    if (String(body.address || "") !== s.address) {
      return json(res, 400, { ok: false, error: "wallet address does not match this session" });
    }
    const keystore = body.keystore;
    if (!keystore || typeof keystore !== "object" || Array.isArray(keystore)) {
      return json(res, 400, { ok: false, error: "keystore must be a JSON object" });
    }
    if (keystore.version !== 3) return json(res, 400, { ok: false, error: "unsupported keystore version" });
    const cryptoBlock = keystore.crypto;
    if (
      !cryptoBlock ||
      cryptoBlock.cipher !== "aes-128-ctr" ||
      cryptoBlock.kdf !== "scrypt" ||
      typeof cryptoBlock.ciphertext !== "string" ||
      typeof cryptoBlock.mac !== "string" ||
      !/^[0-9a-f]+$/i.test(cryptoBlock.ciphertext) ||
      !/^[0-9a-f]+$/i.test(cryptoBlock.mac)
    ) {
      return json(res, 400, { ok: false, error: "unsupported keystore cipher/kdf" });
    }
    if (cryptoBlock.ciphertext.length !== 64) {
      return json(res, 400, { ok: false, error: "keystore ciphertext is not a 32-byte key" });
    }
    if (JSON.stringify(body).match(/"(secret|privateKey|private_key|passphrase|password)"\s*:/i)) {
      return json(res, 400, { ok: false, error: "keystore contains a plaintext field" });
    }
    const record = tenants[s.tenantId];
    if (!record) return json(res, 404, { ok: false, error: "tenant not found" });
    const walletDir = path.join(workspaceFor(record), ".ops", "wallet");
    try {
      await fsp.mkdir(walletDir, { recursive: true, mode: 0o755 });
      const target = path.join(walletDir, "incoming.json");
      await fsp.writeFile(target, `${JSON.stringify({ address: s.address, keystore })}\n`, {
        mode: 0o644,
      });
      await fsp.chmod(target, 0o644);
    } catch (error) {
      return json(res, 500, { ok: false, error: `wallet handoff failed: ${error.message}` });
    }
    return json(res, 200, { ok: true, stored: true });
  }
  if (pathname === "/api/logout" && req.method === "POST") {
    const s = sessionFrom(req);
    if (s) sessions.delete(s.id);
    clearSessionCookie(res);
    return json(res, 200, { ok: true });
  }
  if (pathname === "/api/files" && req.method === "GET") {
    const s = requireSession(req, res);
    if (!s) return;
    const record = tenants[s.tenantId];
    if (!record) return json(res, 404, { ok: false, error: "tenant not found" });
    const files = await listWorkspaceFiles(workspaceFor(record));
    return json(res, 200, { ok: true, files });
  }
  if (pathname === "/api/files/content" && req.method === "GET") {
    const s = requireSession(req, res);
    if (!s) return;
    const record = tenants[s.tenantId];
    if (!record) return json(res, 404, { ok: false, error: "tenant not found" });
    try {
      const root = workspaceFor(record);
      const file = safeWorkspacePath(root, url.searchParams.get("path"));
      const stat = await fsp.stat(file);
      if (!stat.isFile() || stat.size > VAULT_FILE_MAX) throw new Error("file is too large");
      return json(res, 200, { ok: true, content: await fsp.readFile(file, "utf8") });
    } catch (error) {
      return json(res, 400, { ok: false, error: error.message });
    }
  }
  if (pathname === "/api/vault" && req.method === "GET") {
    const s = requireSession(req, res);
    if (!s) return;
    try {
      const state = await vaultState(s);
      return json(res, 200, {
        ok: true,
        network: s.network,
        registry: state.registry,
        nonce: state.nonce,
        files: Object.entries(state.vault.files).map(([filePath, value]) => ({
          path: filePath,
          sha256: value.sha256,
          updatedAt: value.updatedAt,
          bytes: typeof value.content === "string" ? value.content.length : 0,
        })),
      });
    } catch (error) {
      return json(res, 502, { ok: false, error: error.message });
    }
  }
  if (pathname === "/api/vault/prepare" && req.method === "POST") {
    const s = requireSession(req, res);
    if (!s) return;
    if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "origin refused" });
    const network = networks[s.network];
    if (!network?.writable) return json(res, 400, { ok: false, error: "this network is read-only" });
    const record = tenants[s.tenantId];
    if (!record) return json(res, 404, { ok: false, error: "tenant not found" });
    try {
      const body = await readJson(req, 4096);
      const requested = Array.isArray(body.paths) ? body.paths : [body.path];
      if (!requested.length || requested.length > 100) throw new Error("select between 1 and 100 files");
      const root = workspaceFor(record);
      const state = await vaultState(s);
      const files = { ...state.vault.files };
      let total = 0;
      for (const relative of requested) {
        const file = safeWorkspacePath(root, relative);
        const contentText = await fsp.readFile(file, "utf8");
        if (Buffer.byteLength(contentText) > VAULT_FILE_MAX) throw new Error(`${relative} is too large for the vault`);
        total += Buffer.byteLength(contentText);
        files[relative] = {
          sha256: W.contentHash(contentText),
          content: contentText,
          updatedAt: Date.now(),
        };
      }
      if (total > VAULT_TOTAL_MAX) throw new Error("the selected files exceed the vault size cap");
      const vault = {
        format: "rhobuilder.vault/v1",
        network: s.network,
        address: s.address,
        updatedAt: Date.now(),
        files,
      };
      const serialized = W.canonicalJson(vault);
      if (Buffer.byteLength(serialized) > VAULT_TOTAL_MAX) throw new Error("the vault would exceed its size cap");
      const valueBase64 = W.base64Utf8(serialized);
      const nonce = state.nonce + 1;
      const status = await nodeStatus(network);
      const deployData = {
        term: W.vaultDeployTerm(nonce, valueBase64),
        timestamp: Date.now(),
        phloPrice: Number(status.minPhloPrice || 1),
        phloLimit: PHLO_LIMIT,
        validAfterBlockNumber: Math.max(0, Number(status.latestBlockNumber || 0) - 1),
        shardId: status.shardId || network.shard || "",
      };
      const token = randomHex(24);
      prepared.set(token, {
        sessionId: s.id,
        deployData,
        valueBase64,
        nonce,
        paths: requested,
        path: requested[0],
        expires: Date.now() + 10 * 60 * 1000,
      });
      return json(res, 200, { ok: true, token, deployData, nonce, paths: requested });
    } catch (error) {
      return json(res, 400, { ok: false, error: error.message });
    }
  }
  if (pathname === "/api/vault/submit" && req.method === "POST") {
    const s = requireSession(req, res);
    if (!s) return;
    if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "origin refused" });
    const body = await readJson(req, 64 * 1024);
    const plan = prepared.get(String(body.token || ""));
    if (!plan || plan.expires < Date.now() || plan.sessionId !== s.id) {
      return json(res, 400, { ok: false, error: "the prepared deploy expired; prepare it again" });
    }
    prepared.delete(String(body.token));
    const deployer = String(body.deployer || "").toLowerCase();
    const signature = String(body.signature || "").toLowerCase();
    if (deployer !== s.publicKey) return json(res, 403, { ok: false, error: "wrong deployer key" });
    let valid = false;
    try {
      valid = W.verifyDeploy(s.publicKey, plan.deployData, signature);
    } catch {
      valid = false;
    }
    if (!valid) return json(res, 401, { ok: false, error: "deploy signature refused" });
    try {
      const network = networks[s.network];
      const block = await submitDeploy(network, plan.deployData, deployer, signature);
      const blockHash = block?.block?.blockHash;
      if (!blockHash) throw new Error("the node did not return the inclusion block");
      // ProcessedWithSuccess only says the deploy ran. Confirm the signed slot
      // actually advanced at the inclusion block; a stale nonce or a rejected
      // insert would otherwise look like a successful save.
      const registry = W.registryUriOfPublicKey(s.publicKey);
      let confirmed = null;
      for (let i = 0; i < 20; i++) {
        confirmed = await registryAtBlock(network, registry, blockHash);
        if (confirmed?.nonce === plan.nonce && confirmed.valueBase64 === plan.valueBase64) break;
        await sleep(1000);
      }
      if (confirmed && confirmed.nonce !== plan.nonce) {
        throw new Error("another save advanced this registry slot first; refresh and retry");
      }
      const verified = Boolean(
        confirmed &&
          confirmed.nonce === plan.nonce &&
          confirmed.valueBase64 === plan.valueBase64,
      );
      return json(res, 200, {
        ok: true,
        verified,
        warning: verified
          ? undefined
          : "the deploy was included; the readable node has not confirmed the slot yet",
        deployId: signature,
        block: block?.block || null,
        nonce: plan.nonce,
        paths: plan.paths || [plan.path],
        path: plan.path,
      });
    } catch (error) {
      return json(res, 502, { ok: false, error: error.message });
    }
  }
  if (pathname === "/api/vault/restore" && req.method === "POST") {
    const s = requireSession(req, res);
    if (!s) return;
    if (!sameOrigin(req)) return json(res, 403, { ok: false, error: "origin refused" });
    const body = await readJson(req, 4096);
    const record = tenants[s.tenantId];
    if (!record) return json(res, 404, { ok: false, error: "tenant not found" });
    try {
      const state = await vaultState(s);
      const entry = state.vault.files[body.path];
      if (!entry || typeof entry.content !== "string") {
        return json(res, 404, { ok: false, error: "that file is not in the vault" });
      }
      if (W.contentHash(entry.content) !== entry.sha256) {
        return json(res, 409, { ok: false, error: "the vault entry failed its hash check" });
      }
      const root = workspaceFor(record);
      const file = safeWorkspacePath(root, body.path);
      await fsp.mkdir(path.dirname(file), { recursive: true });
      const stat = await fsp.stat(root);
      // A restore may create nested directories as root. Give every new parent
      // back to the DynamicUser so the studio can keep editing the file.
      let parent = path.dirname(file);
      while (parent.startsWith(root + path.sep)) {
        await fsp.chown(parent, stat.uid, stat.gid);
        parent = path.dirname(parent);
      }
      const temp = `${file}.${process.pid}.tmp`;
      await fsp.writeFile(temp, entry.content, { mode: 0o600 });
      await fsp.chown(temp, stat.uid, stat.gid);
      await fsp.rename(temp, file);
      return json(res, 200, { ok: true, path: body.path, sha256: entry.sha256 });
    } catch (error) {
      return json(res, 400, { ok: false, error: error.message });
    }
  }
  return json(res, 404, { ok: false, error: "not found" });
}

const proxy = httpProxy.createProxyServer({ ws: true, changeOrigin: false, xfwd: false });
proxy.on("error", (error, req, res) => {
  console.error(`proxy error: ${error.message}`);
  if (res && typeof res.writeHead === "function") {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
    res.end("studio unavailable");
  }
});

async function handleRequest(req, res) {
  const host = hostOf(req);
  const url = new URL(req.url || "/", "http://gateway");
  if (host !== PUBLIC_HOST) {
    const record = tenantFromHost(host);
    if (!record) return text(res, 404, "unknown studio host");
    if (!(await isActive(record.id))) return text(res, 503, "this studio is asleep; sign in again at https://" + PUBLIC_HOST + "/");
    record.lastSeen = Date.now();
    saveTenants();
    return proxy.web(req, res, { target: `http://127.0.0.1:${record.port}` });
  }
  if (url.pathname.startsWith("/api/")) return handleApi(req, res, url);
  if (url.pathname === "/" || url.pathname === "/index.html") return serveStatic(res, "index.html");
  if (url.pathname === "/vault" || url.pathname === "/vault.html") return serveStatic(res, "vault.html");
  if (url.pathname === "/app.js") return serveStatic(res, "app.js");
  if (url.pathname === "/vault.js") return serveStatic(res, "vault.js");
  if (url.pathname === "/wallet.js") return serveStatic(res, "wallet.js");
  if (url.pathname === "/styles.css") return serveStatic(res, "styles.css");
  if (url.pathname === "/healthz") return json(res, 200, { ok: true });
  return text(res, 404, "not found");
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    console.error(error.stack || error.message);
    if (!res.headersSent) json(res, 500, { ok: false, error: "gateway error" });
    else res.end();
  });
});

server.on("upgrade", async (req, socket, head) => {
  try {
    const host = hostOf(req);
    const record = tenantFromHost(host);
    if (!record || !(await isActive(record.id))) {
      socket.destroy();
      return;
    }
    record.lastSeen = Date.now();
    saveTenants();
    const id = record.id;
    wsByTenant.set(id, (wsByTenant.get(id) || 0) + 1);
    socket.once("close", () => {
      const left = (wsByTenant.get(id) || 1) - 1;
      if (left > 0) wsByTenant.set(id, left);
      else wsByTenant.delete(id);
    });
    socket.once("error", () => {
      const left = (wsByTenant.get(id) || 1) - 1;
      if (left > 0) wsByTenant.set(id, left);
      else wsByTenant.delete(id);
    });
    proxy.ws(req, socket, head, { target: `http://127.0.0.1:${record.port}` });
  } catch {
    socket.destroy();
  }
});

setInterval(() => {
  for (const [id, challenge] of challenges) if (challenge.expires < Date.now()) challenges.delete(id);
  for (const [id, plan] of prepared) if (plan.expires < Date.now()) prepared.delete(id);
  for (const [id, session] of sessions) if (Date.now() - session.createdAt > SESSION_TTL_MS) sessions.delete(id);
}, 60_000).unref();

setInterval(async () => {
  for (const record of Object.values(tenants)) {
    if (!record.port || !record.lastSeen) continue;
    if ((wsByTenant.get(record.id) || 0) > 0) continue;
    if (Date.now() - record.lastSeen < IDLE_MINUTES * 60_000) continue;
    if (!(await isActive(record.id))) continue;
    await systemctl(["stop", tenantUnit(record.id)]).catch(() => {});
    console.log(`tenant ${record.id}: stopped after idle`);
  }
}, 60_000).unref();

server.listen(PORT, HOST, () => {
  console.log(`rev-gateway: http://${HOST}:${PORT} for ${PUBLIC_HOST} and *.${TENANT_DOMAIN}`);
});
