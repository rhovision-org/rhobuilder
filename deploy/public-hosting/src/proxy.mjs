// Same-origin HTTP and WebSocket reverse proxy to a user's isolated DSH instance.
// Injects the server-held DSH cookie and never forwards DSH auth Set-Cookie headers.
import http from "node:http";
import net from "node:net";

import { SESSION_COOKIE } from "./sessions.mjs";

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function isHiddenCookie(name) {
  return name.toLowerCase().startsWith("dsh-auth-") || name === SESSION_COOKIE;
}

export function filterRequestCookie(header) {
  return String(header || "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !isHiddenCookie(part.split("=", 1)[0]))
    .join("; ");
}

export function filterResponseHeaders(headers) {
  const out = {};
  for (const [name, value] of Object.entries(headers || {})) {
    if (name.toLowerCase() === "set-cookie") continue;
    if (HOP_BY_HOP.has(name.toLowerCase())) continue;
    out[name] = value;
  }
  const cookies = headers?.["set-cookie"];
  if (Array.isArray(cookies)) {
    const kept = cookies.filter((cookie) => {
      const pair = String(cookie).split(";", 1)[0];
      const name = pair.slice(0, Math.max(0, pair.indexOf("=")));
      return name && !name.toLowerCase().startsWith("dsh-auth-");
    });
    if (kept.length > 0) out["set-cookie"] = kept;
  }
  return out;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error("request body is too large"), { code: "too_large" }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function upstreamHeaders(req, cookie, authority, body) {
  const headers = {};
  for (const [name, value] of Object.entries(req.headers || {})) {
    const lower = name.toLowerCase();
    if (lower === "cookie" || lower === "host") continue;
    if (body !== undefined && lower === "content-length") continue;
    headers[lower] = value;
  }
  headers.host = req.headers.host || authority;
  const kept = filterRequestCookie(req.headers.cookie);
  headers.cookie = kept ? `${kept}; ${cookie}` : cookie;
  if (body !== undefined) headers["content-length"] = String(body.length);
  return headers;
}

// @state:SM-AUTH-002
export function proxyHttp({
  port,
  cookie,
  authority,
  req,
  res,
  maxBodyBytes,
  reauth,
  onAuthFailure,
}) {
  return new Promise((resolve) => {
    let body;
    const hasBody = !["GET", "HEAD"].includes(String(req.method).toUpperCase());
    const proceed = async () => {
      if (hasBody) {
        try {
          body = await readBody(req, maxBodyBytes);
        } catch (error) {
          if (error?.code === "too_large") {
            res.writeHead(413, { "content-type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: "request body is too large" }));
          } else {
            res.writeHead(400, { "content-type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: "request body could not be read" }));
          }
          resolve({ status: 413 });
          return;
        }
      }
      let currentCookie = cookie;
      let attempts = 0;
      const attempt = () => {
        attempts += 1;
        const request = http.request(
          {
            host: "127.0.0.1",
            port,
            method: req.method,
            path: req.url,
            headers: upstreamHeaders(req, currentCookie, authority, body),
          },
          (response) => {
            if (response.statusCode === 401) {
              response.resume();
              if (attempts === 1 && typeof reauth === "function") {
                Promise.resolve(reauth())
                  .then((next) => {
                    if (next) {
                      currentCookie = next;
                      attempt();
                    } else {
                      authFailure();
                    }
                  })
                  .catch(() => authFailure());
                return;
              }
              authFailure();
              return;
            }
            finish(response.statusCode, response);
          },
        );
        request.on("error", () => {
          if (!res.headersSent) {
            res.writeHead(502, { "content-type": "application/json" });
            res.end(
              JSON.stringify({ ok: false, error: "the studio instance is unavailable" }),
            );
          } else {
            res.destroy();
          }
          resolve({ status: 502 });
        });
        if (body !== undefined) request.write(body);
        request.end();
      };
      const authFailure = () => {
        if (!res.headersSent) {
          if (typeof onAuthFailure === "function") {
            onAuthFailure(req, res);
          } else {
            const body = JSON.stringify({
              ok: false,
              code: "signed-out",
              error: "Sign in again to continue.",
            });
            res.writeHead(401, {
              "content-type": "application/json; charset=utf-8",
              "cache-control": "no-store",
              "content-length": Buffer.byteLength(body),
            });
            res.end(body);
          }
        }
        resolve({ status: 401 });
      };
      const finish = (status, response) => {
        if (!response) {
          if (!res.headersSent) {
            res.writeHead(status, { "content-type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: "studio authentication expired" }));
          }
          resolve({ status });
          return;
        }
        res.writeHead(status, filterResponseHeaders(response.headers));
        response.pipe(res);
        response.on("end", () => resolve({ status }));
        response.on("error", () => {
          res.destroy();
          resolve({ status });
        });
      };
      attempt();
    };
    void proceed();
  });
}

// @state:SM-AUTH-002
export function proxyUpgrade({
  port,
  cookie,
  authority,
  req,
  socket,
  head,
  onClose,
  onAuthFailure,
}) {
  const upstream = net.connect(port, "127.0.0.1");
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    onClose?.();
  };
  const destroy = () => {
    if (closed) return;
    closed = true;
    upstream.destroy();
    socket.destroy();
    onClose?.();
  };
  const lines = [`${req.method} ${req.url} HTTP/1.1`];
  const raw = req.rawHeaders || [];
  for (let index = 0; index < raw.length; index += 2) {
    const name = raw[index];
    const value = raw[index + 1];
    const lower = String(name).toLowerCase();
    if (lower === "host" || lower === "cookie") continue;
    lines.push(`${name}: ${value}`);
  }
  lines.push(`Host: ${req.headers.host || authority}`);
  const kept = filterRequestCookie(req.headers.cookie);
  lines.push(`Cookie: ${kept ? `${kept}; ${cookie}` : cookie}`);
  upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
  if (head && head.length > 0) upstream.write(head);
  let buffered = Buffer.alloc(0);
  let decided = false;
  const refuse = () => {
    const body = JSON.stringify({
      ok: false,
      code: "signed-out",
      error: "Sign in again to continue.",
    });
    try {
      socket.write(
        `HTTP/1.1 401 Unauthorized\r\ncontent-type: application/json; charset=utf-8\r\ncache-control: no-store\r\ncontent-length: ${Buffer.byteLength(body)}\r\nconnection: close\r\n\r\n${body}`,
      );
    } catch {
      // The socket may already be gone.
    }
    onAuthFailure?.();
    destroy();
  };
  const inspect = (chunk) => {
    buffered = Buffer.concat([buffered, chunk]);
    const cut = buffered.indexOf("\r\n\r\n");
    if (cut < 0 && buffered.length < 8192) return;
    const headText = buffered.subarray(0, cut < 0 ? buffered.length : cut).toString("latin1");
    if (/^HTTP\/1\.[01] 401\b/.test(headText)) {
      upstream.removeListener("data", inspect);
      refuse();
      return;
    }
    decided = true;
    upstream.removeListener("data", inspect);
    socket.write(buffered);
    upstream.pipe(socket);
  };
  upstream.on("data", inspect);
  socket.pipe(upstream);
  upstream.on("error", destroy);
  socket.on("error", destroy);
  upstream.on("close", () => {
    if (!decided) destroy();
    else destroy();
  });
  socket.on("close", destroy);
  return { close: destroy };
}
