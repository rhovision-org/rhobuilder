import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import test from "node:test";

import { proxyHttp, proxyUpgrade } from "../src/proxy.mjs";

const RAW = "dsh web authentication required; reopen the URL printed by dsh web.\n";

async function upstream(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: server.address().port,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function clientResponse() {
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
    end(body) {
      this.headersSent = true;
      this.body = body === undefined ? "" : String(body);
    },
    destroy() {},
  };
}

// @state:SM-AUTH-002
test("proxyHttp normalizes a second upstream 401 instead of piping DSH text", async () => {
  let attempts = 0;
  const fake = await upstream((req, res) => {
    attempts += 1;
    res.writeHead(401, { "content-type": "text/plain" });
    res.end(RAW);
  });
  try {
    const res = clientResponse();
    let reauths = 0;
    const req = { method: "GET", url: "/", headers: { host: "studio.test", accept: "text/html" } };
    const result = await proxyHttp({
      port: fake.port,
      cookie: "dsh-auth-x=old",
      authority: "studio.test",
      req,
      res,
      maxBodyBytes: 1024,
      reauth: async () => {
        reauths += 1;
        return "dsh-auth-x=new";
      },
      onAuthFailure(_req, out) {
        out.writeHead(401, { "content-type": "text/html; charset=utf-8" });
        out.end("<h1>Sign in required</h1>");
      },
    });
    assert.equal(result.status, 401);
    assert.equal(attempts, 2);
    assert.equal(reauths, 1);
    assert.equal(res.status, 401);
    assert.match(res.headers["content-type"], /text\/html/);
    assert.match(res.body, /Sign in required/);
    assert.doesNotMatch(res.body, /dsh web authentication required/);
  } finally {
    await fake.close();
  }
});

// @state:SM-AUTH-002
test("proxyHttp writes structured signed-out JSON when reauth yields no cookie", async () => {
  let attempts = 0;
  const fake = await upstream((req, res) => {
    attempts += 1;
    res.writeHead(401, { "content-type": "text/plain" });
    res.end(RAW);
  });
  try {
    const res = clientResponse();
    const req = { method: "GET", url: "/rhobuilder/api/x", headers: { host: "studio.test", accept: "application/json" } };
    await proxyHttp({
      port: fake.port,
      cookie: "dsh-auth-x=old",
      authority: "studio.test",
      req,
      res,
      maxBodyBytes: 1024,
      reauth: async () => "",
    });
    assert.equal(attempts, 1);
    assert.equal(res.status, 401);
    const body = JSON.parse(res.body);
    assert.equal(body.code, "signed-out");
    assert.doesNotMatch(res.body, /dsh web authentication required/);
  } finally {
    await fake.close();
  }
});

// @state:SM-AUTH-002
test("a WebSocket upstream 401 is answered with structured JSON, not the raw DSH body", async () => {
  const fake = await upstream((req, res) => {
    res.writeHead(401, { "content-type": "text/plain" });
    res.end(RAW);
  });
  const proxy = net.createServer((socket) => {
    let buffer = "";
    const onData = (chunk) => {
      buffer += chunk.toString("latin1");
      if (!buffer.includes("\r\n\r\n")) return;
      socket.removeListener("data", onData);
      const [head] = buffer.split("\r\n\r\n", 1);
      const lines = head.split("\r\n");
      const headers = {};
      const rawHeaders = [];
      for (const line of lines.slice(1)) {
        const index = line.indexOf(":");
        if (index < 1) continue;
        const name = line.slice(0, index).trim();
        const value = line.slice(index + 1).trim();
        headers[name.toLowerCase()] = value;
        rawHeaders.push(name, value);
      }
      proxyUpgrade({
        port: fake.port,
        cookie: "dsh-auth-x=cookie",
        authority: "studio.test",
        req: { method: "GET", url: "/ws", headers, rawHeaders },
        socket,
        head: null,
        onAuthFailure() {},
      });
    };
    socket.on("data", onData);
  });
  await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  try {
    const response = await new Promise((resolve, reject) => {
      const socket = net.connect(proxy.address().port, "127.0.0.1");
      let text = "";
      socket.on("connect", () => {
        socket.write(
          "GET /ws HTTP/1.1\r\nHost: studio.test\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
        );
      });
      socket.on("data", (chunk) => {
        text += chunk.toString("latin1");
      });
      socket.on("close", () => resolve(text));
      socket.on("error", (error) => {
        if (text) resolve(text);
        else reject(error);
      });
    });
    assert.match(response, /^HTTP\/1\.1 401 /);
    assert.match(response, /signed-out/);
    assert.doesNotMatch(response, /dsh web authentication required/);
  } finally {
    await new Promise((resolve) => proxy.close(resolve));
    await fake.close();
  }
});
