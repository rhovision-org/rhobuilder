// Browser entry auth: replace DSH's bare 401 text with an actionable branded page while
// preserving launch-token redirects and serving the SPA for authenticated sessions.
import assert from "node:assert/strict";
import test from "node:test";

import { apply } from "../index.js";

const PEER = { id: "browser-peer" };

function response() {
  return {
    status: 0,
    headers: {},
    body: "",
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers ?? {};
      return this;
    },
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = body === undefined ? "" : Buffer.isBuffer(body) ? body.toString() : String(body);
    },
  };
}

function setup({ authorizeIndex, config = {}, readResource } = {}) {
  const routes = new Map();
  const reads = [];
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
        reads.push({ url: request.url, method: request.method, peer });
        if (readResource) return readResource(request, peer);
        return new Response("<!doctype html><html><body>rhobuilder SPA</body></html>", {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      },
    },
    connection: {
      browserPeer: PEER,
      authorizeIndex,
      admit: () => ({ peer: PEER }),
    },
  };
  apply(ctx, config);
  return { routes, reads };
}

function request(method, url) {
  return { method, url, headers: {} };
}

test("a bare entry renders an actionable sign-in page instead of DSH's plain 401", async () => {
  const { routes } = setup({
    authorizeIndex(req, res) {
      res.writeHead(401, { "content-type": "text/plain; charset=utf-8" });
      res.end("dsh web authentication required; reopen the URL printed by dsh web.\n");
      return false;
    },
  });
  const res = response();
  routes.get("exact:/").handler(request("GET", "/"), res);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(res.status, 401);
  assert.match(res.headers["content-type"], /text\/html/);
  assert.equal(res.headers["cache-control"], "no-store");
  assert.match(res.body, /<h1>Sign in required<\/h1>/);
  assert.match(res.body, /\?token=/);
  assert.match(res.body, /printed by the rhobuilder launcher/);
  assert.doesNotMatch(res.body, /dsh web authentication required/);

  const head = response();
  routes.get("exact:/").handler(request("HEAD", "/"), head);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(head.status, 401);
  assert.equal(head.body, "");
});

test("a valid launch token still redirects and sets the DSH cookie", async () => {
  const { routes } = setup({
    authorizeIndex(req, res) {
      res.writeHead(303, {
        "cache-control": "no-store",
        location: "./",
        "set-cookie": "dsh-auth-test=cookie; Path=/; HttpOnly; SameSite=Strict",
      });
      res.end();
      return false;
    },
  });
  const res = response();
  routes.get("exact:/").handler(request("GET", "/?token=abc"), res);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(res.status, 303);
  assert.equal(res.headers.location, "./");
  assert.match(res.headers["set-cookie"], /dsh-auth-test=cookie/);
  assert.equal(res.body, "");
});

test("an authenticated session receives the branded SPA index", async () => {
  const { routes, reads } = setup({ authorizeIndex: () => true });
  const res = response();
  routes.get("exact:/").handler(request("GET", "/"), res);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(res.status, 200);
  assert.match(res.body, /rhobuilder SPA/);
  assert.equal(reads.length, 1);
  assert.equal(reads[0].method, "GET");
  assert.equal(reads[0].url, "http://studio.invalid/index.html");
  assert.equal(reads[0].peer, PEER);

  const head = response();
  routes.get("exact:/").handler(request("HEAD", "/"), head);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(head.status, 200);
  assert.equal(head.body, "");
});

test("public mode points the sign-in page at the control-plane login", async () => {
  const { routes } = setup({
    config: {
      environment: "public",
      hosted: true,
      publicUrl: "https://studio.example.com",
    },
    authorizeIndex(req, res) {
      res.writeHead(401, {});
      res.end("unauthorized");
      return false;
    },
  });
  const res = response();
  routes.get("exact:/").handler(request("GET", "/"), res);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(res.status, 401);
  assert.match(res.body, /href="https:\/\/studio\.example\.com\/login"/);
  assert.match(res.body, />Sign in</);
});
