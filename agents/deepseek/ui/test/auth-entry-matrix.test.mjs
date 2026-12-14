import assert from "node:assert/strict";
import test from "node:test";

import { apply, ENTRY_PATHS } from "../index.js";

const PEER = { id: "browser-peer" };

function response() {
  return {
    status: 0,
    headers: {},
    body: "",
    headersSent: false,
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers ?? {};
      this.headersSent = true;
      return this;
    },
    setHeader(name, value) {
      this.headers[name] = value;
    },
    write() {},
    end(body) {
      this.headersSent = true;
      this.body = body === undefined ? "" : Buffer.isBuffer(body) ? body.toString() : String(body);
    },
  };
}

function setup({ authorizeIndex, readResource, admit, isTrusted } = {}) {
  const routes = new Map();
  const ctx = {
    webServer: {
      tapIndex() {
        return () => {};
      },
      register(route) {
        routes.set(`${route.kind}:${route.path}`, route);
        return () => {};
      },
      async readResource(request, peer) {
        if (readResource) return readResource(request, peer);
        return new Response("<!doctype html><html><body>rhobuilder SPA</body></html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      },
    },
    connection: {
      browserPeer: PEER,
      authorizeIndex: authorizeIndex || (() => true),
      admit: admit || (() => ({ peer: PEER })),
      isTrusted: isTrusted || (() => true),
    },
  };
  apply(ctx, { environment: "local" });
  return { routes, ctx };
}

function request(method, url) {
  return { method, url, headers: {} };
}

async function call(route, req) {
  const res = response();
  route.handler(req, res);
  await new Promise((resolve) => setImmediate(resolve));
  return res;
}

// @state:SM-AUTH-001
test("every DSH index path shares the entry handler and never relays a raw denial", async () => {
  assert.deepEqual(ENTRY_PATHS, ["/", "/index.html"]);
  const { routes, ctx } = setup({
    authorizeIndex(req, res) {
      res.writeHead(403, { "content-type": "text/plain" });
      res.end("dsh web authentication required; reopen the URL printed by dsh web.\n");
      return false;
    },
  });
  assert.deepEqual(ENTRY_PATHS, ["/", "/index.html"]);
  const root = await call(routes.get("exact:/"), request("GET", "/"));
  const indexRes = response();
  ctx.connection.authorizeIndex(request("GET", "/index.html"), indexRes);
  for (const res of [root, indexRes]) {
    assert.equal(res.status, 401);
    assert.match(res.headers["content-type"], /text\/html/);
    assert.match(res.body, /Sign in required/);
    assert.match(res.body, /\?token=/);
    assert.doesNotMatch(res.body, /dsh web authentication required/);
  }
  assert.equal(routes.has("exact:/index.html"), false, "the fallback index path is not shadowed");
  const silent = setup({
    authorizeIndex() {
      return false;
    },
  });
  const blank = response();
  silent.ctx.connection.authorizeIndex(request("GET", "/index.html"), blank);
  assert.equal(blank.status, 401);
  assert.match(blank.body, /Sign in required/);
});

// @state:SM-AUTH-003
test("a token on a noncanonical entry path redirects to the canonical root", async () => {
  let called = false;
  const { ctx } = setup({
    authorizeIndex() {
      called = true;
      return true;
    },
  });
  const res = response();
  ctx.connection.authorizeIndex(request("GET", "/index.html?token=launch-token"), res);
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, "/?token=launch-token");
  assert.equal(called, false);
});

// @state:SM-AUTH-001
test("an upstream readResource 401 becomes the branded sign-in page", async () => {
  const { routes } = setup({
    authorizeIndex: () => true,
    readResource: async () =>
      new Response("dsh web authentication required; reopen the URL printed by dsh web.\n", {
        status: 401,
        headers: { "content-type": "text/plain" },
      }),
  });
  const res = await call(routes.get("exact:/"), request("GET", "/"));
  assert.equal(res.status, 401);
  assert.match(res.body, /Sign in required/);
  assert.doesNotMatch(res.body, /dsh web authentication required/);
});

// @state:SM-AUTH-001
test("an untrusted Host gets an explanatory HTML refusal, not plain auth text", async () => {
  const { routes } = setup({ isTrusted: () => false });
  const res = await call(routes.get("exact:/"), request("GET", "/"));
  assert.equal(res.status, 403);
  assert.match(res.headers["content-type"], /text\/html/);
  assert.match(res.body, /Open the studio at its configured address/);
});

// @state:SM-AUTH-004
test("a throwing admission API fails closed with structured auth state", async () => {
  const { routes } = setup({
    admit() {
      throw new Error("connection API mismatch");
    },
  });
  const res = await call(
    routes.get("prefix:/rhobuilder/api"),
    request("GET", "/rhobuilder/api/studio/catalog"),
  );
  assert.equal(res.status, 401);
  const body = JSON.parse(res.body);
  assert.equal(body.code, "signed-out");
  assert.match(body.error, /Sign in|Signed out/);
  const docs = await call(
    routes.get("prefix:/docs"),
    request("GET", "/docs/"),
  );
  assert.equal(docs.status, 401);
  assert.match(docs.headers["content-type"], /text\/html/);
  assert.doesNotMatch(docs.body, /dsh web authentication required/);
});
