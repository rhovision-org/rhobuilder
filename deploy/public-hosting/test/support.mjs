// Offline fixtures for the public control-plane tests: a mock OAuth provider, fake DSH
// upstreams, a fake instance controller and a request helper with a fixed public Host.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createAccountStore } from "../src/accounts.mjs";
import { normalizeConfig } from "../src/config.mjs";
import { createPublicServer } from "../src/server.mjs";

export const HOST = "studio.test";
export const ORIGIN = "http://studio.test";

export function request(port, path, options = {}) {
  const { method = "GET", headers = {}, body, rawBody, host = HOST } = options;
  return new Promise((resolve, reject) => {
    const payload =
      rawBody !== undefined
        ? rawBody
        : body === undefined
          ? undefined
          : JSON.stringify(body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path,
        method,
        headers: {
          host,
          ...(payload
            ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString();
          let json;
          try {
            json = JSON.parse(text);
          } catch {
            json = undefined;
          }
          resolve({ status: res.statusCode, headers: res.headers, body: text, json });
        });
      },
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

export function cookiePair(setCookie, name) {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const raw of list) {
    const pair = String(raw).split(";", 1)[0].trim();
    if (pair.startsWith(`${name}=`)) return pair;
  }
  return "";
}

export function setCookieHeader(setCookie, name) {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return list.find((raw) => String(raw).startsWith(`${name}=`)) || "";
}

export async function startMockIdp({ clients = { "github-client": "github-secret", "google-client": "google-secret" } } = {}) {
  const state = {
    identity: {
      provider: "github",
      subject: "github-1",
      email: "alice@example.com",
      emailVerified: true,
      displayName: "Alice",
      login: "alice",
    },
    tokenError: false,
    tokenCalls: 0,
    userCalls: 0,
  };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    const reply = (status, value) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (req.url === "/token" && req.method === "POST") {
      state.tokenCalls += 1;
      const params = new URLSearchParams(body);
      if (state.tokenError || params.get("code") === "bad") {
        return reply(400, { error: "invalid_grant", error_description: "bad code" });
      }
      if (!params.get("code_verifier")) return reply(400, { error: "no_verifier" });
      const clientId = params.get("client_id") || "";
      const clientSecret = params.get("client_secret") || "";
      const redirectUri = params.get("redirect_uri") || "";
      if (!clientId || !clientSecret || !redirectUri) {
        return reply(400, { error: "invalid_client", error_description: "missing client details" });
      }
      if (clients[clientId] !== clientSecret) {
        return reply(401, { error: "invalid_client", error_description: "wrong client secret" });
      }
      return reply(200, { access_token: "test-access-token", token_type: "bearer" });
    }
    if (req.url === "/user") {
      state.userCalls += 1;
      const id = state.identity;
      if (id.provider === "google") {
        return reply(200, {
          sub: id.subject,
          email: id.email,
          email_verified: id.emailVerified !== false,
          name: id.displayName,
        });
      }
      return reply(200, {
        id: id.subject,
        login: id.login || id.displayName,
        name: id.displayName,
        email: null,
      });
    }
    if (req.url === "/emails") {
      const id = state.identity;
      return reply(200, [
        { email: id.email, primary: true, verified: id.emailVerified !== false },
      ]);
    }
    reply(404, { error: "not found" });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  return {
    url: `http://127.0.0.1:${port}`,
    state,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

export async function startFakeDsh(label, listenPort = 0) {
  const token = `launch-${label}`;
  const state = { label, token, cookie: "", tokenExchanges: 0, revokeOnce: false, calls: [] };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    const url = new URL(req.url, "http://fake");
    state.calls.push({ method: req.method, url: req.url, host: req.headers.host, body });
    const reply = (status, value, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(value));
    };
    if (
      req.method === "GET" &&
      url.pathname === "/" &&
      url.searchParams.get("token") === token
    ) {
      state.tokenExchanges += 1;
      const authority = req.headers.host || "";
      const name = `dsh-auth-${createHash("sha256").update(authority).digest("hex").slice(0, 8)}`;
      state.cookie = `${name}=secret-${label}`;
      res.writeHead(303, {
        location: "./",
        "set-cookie": `${state.cookie}; Path=/; HttpOnly; SameSite=Strict`,
        "cache-control": "no-store",
      });
      res.end();
      return;
    }
    const cookie = req.headers.cookie || "";
    if (!state.cookie || !cookie.includes(state.cookie)) {
      return reply(401, { ok: false, code: "signed-out" });
    }
    if (state.revokeOnce) {
      state.revokeOnce = false;
      return reply(401, { ok: false, code: "expired" });
    }
    if (url.pathname === "/rhobuilder/api/health") {
      return reply(
        200,
        { schema: "rhobuilder.studio-health/v1", ok: true, signedIn: true, upstream: label },
        { "set-cookie": "dsh-auth-other=leak; Path=/" },
      );
    }
    if (url.pathname === "/echo" && req.method === "POST") {
      return reply(200, {
        upstream: label,
        host: req.headers.host,
        origin: req.headers.origin || "",
        cookiePresent: cookie.includes("dsh-auth-"),
        sawPublicCookie: cookie.includes("rb_public_session"),
        body,
      });
    }
    res.writeHead(200, { "content-type": "text/plain" });
    res.end(`upstream:${label}:${url.pathname}${url.search}`);
  });
  const sockets = new Set();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  server.on("upgrade", (req, socket) => {
    const cookie = req.headers.cookie || "";
    if (!state.cookie || !cookie.includes(state.cookie)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nconnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    state.calls.push({ method: "UPGRADE", url: req.url, host: req.headers.host, body: "" });
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\n\r\n",
    );
    socket.on("data", (chunk) => socket.write(`echo:${label}:${chunk}`));
  });
  await new Promise((resolve) => server.listen(listenPort, "127.0.0.1", resolve));
  const port = server.address().port;
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    launchUrl: `http://127.0.0.1:${port}/?token=${token}`,
    state,
    close: () => {
      for (const socket of sockets) socket.destroy();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

export function fakeController(dshByUser, { ensure = null, controllerGate = null } = {}) {
  const active = new Set();
  const calls = [];
  return {
    calls,
    async start(id) {
      calls.push(["start", id]);
      if (controllerGate?.start) await controllerGate.start(id);
      active.add(id);
    },
    async stop(id) {
      calls.push(["stop", id]);
      active.delete(id);
    },
    async status(id) {
      return active.has(id) ? "active" : "inactive";
    },
    async url(id) {
      calls.push(["url", id]);
      if (controllerGate?.url) {
        const override = await controllerGate.url(id);
        if (override !== undefined) return override;
      }
      if (!active.has(id)) return "";
      if (!dshByUser[id] && ensure) {
        dshByUser[id] = await ensure(id);
      }
      return dshByUser[id]?.launchUrl || "";
    },
  };
}

export async function startControlPlane({
  users,
  dsh,
  idp,
  configOverrides = {},
  createDsh = null,
  controllerGate = null,
}) {
  const directory = mkdtempSync(join(tmpdir(), "rhobuilder-public-test-"));
  const accountsFile = join(directory, "accounts.sqlite3");
  const runtimeEnvDir = join(directory, "accounts");
  const store = createAccountStore({ file: accountsFile });
  for (const user of users) {
    store.importLegacy(user);
  }
  store.close();
  const raw = {
    publicUrl: ORIGIN,
    listen: "127.0.0.1:3090",
    stateDir: directory,
    accountsFile,
    sessionSecret: "test-session-secret-".padEnd(48, "x"),
    idleMinutes: 5,
    maxActive: 4,
    startTimeoutMs: 2000,
    pollMs: 10,
    oauth: {
      github: {
        clientId: "github-client",
        clientSecret: "github-secret",
        authorizeUrl: `${idp.url}/authorize`,
        tokenUrl: `${idp.url}/token`,
        userUrl: `${idp.url}/user`,
        emailsUrl: `${idp.url}/emails`,
      },
      google: {
        clientId: "google-client",
        clientSecret: "google-secret",
        authorizeUrl: `${idp.url}/authorize`,
        tokenUrl: `${idp.url}/token`,
        userUrl: `${idp.url}/user`,
      },
    },
    instance: { helper: "/nonexistent/helper", runtimeEnvDir },
    ...configOverrides,
  };
  const config = normalizeConfig(raw);
  const dshByUser = Object.fromEntries(
    users.map((user) => [user.id, dsh?.[user.id]]),
  );
  const createdDsh = [];
  const controller = fakeController(dshByUser, {
    controllerGate,
    ensure: createDsh
      ? async (id) => {
          const created = await createDsh(id);
          createdDsh.push(created);
          return created;
        }
      : null,
  });
  const app = createPublicServer({
    config,
    controller,
    logger: { info() {}, warn() {}, error() {} },
  });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const port = app.server.address().port;
  return {
    directory,
    accountsFile,
    runtimeEnvDir,
    config,
    controller,
    app,
    port,
    accountStore: app.accountStore,
    createdDsh,
    close: async () => {
      await app.close();
      for (const fake of createdDsh) await fake.close();
    },
  };
}

export async function login(control, idp, provider, options = {}) {
  const { next = "/", code = "good", cookieOverride = null } = options;
  const start = await request(
    control.port,
    `/oauth/${provider}/start?next=${encodeURIComponent(next)}`,
  );
  assert.equal(start.status, 302, `start failed: ${start.status} ${start.body}`);
  const location = new URL(start.headers.location);
  const state = location.searchParams.get("state");
  const stateCookie = cookieOverride ?? cookiePair(start.headers["set-cookie"], "rb_oauth_state");
  const callback = await request(
    control.port,
    `/oauth/${provider}/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    { headers: { cookie: stateCookie } },
  );
  return { start, location, state, stateCookie, callback };
}

export async function sessionCookieFor(control, idp, user, provider, options = {}) {
  idp.state.identity = {
    provider,
    subject: user.subject || `${provider}-subject-${user.id}`,
    email: user.email,
    emailVerified: true,
    displayName: user.displayName || user.id,
    login: user.id,
  };
  const result = await login(control, idp, provider, options);
  assert.equal(result.callback.status, 302, result.callback.body);
  const cookie = cookiePair(result.callback.headers["set-cookie"], "rb_public_session");
  assert.ok(cookie, "expected a public session cookie");
  return { ...result, cookie };
}

export function tempUser(id, port, overrides = {}) {
  const base = join(tmpdir(), `rhobuilder-public-${id}`);
  mkdirSync(base, { recursive: true });
  return {
    id,
    email: `${id}@example.com`,
    provider: "github",
    displayName: id,
    port,
    home: join(base, "home"),
    workspace: join(base, "workspace"),
    stateDir: join(base, "state"),
    enabled: true,
    ...overrides,
  };
}

export function writeJson(path, value) {
  writeFileSync(path, JSON.stringify(value, null, 2));
}
