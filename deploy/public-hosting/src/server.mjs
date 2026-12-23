// rhobuilder-public control plane: OAuth sign-in at one origin, per-user isolated DSH
// instances, same-origin HTTP/WebSocket proxying. Provider keys and wallet passwords
// transit proxied request bodies in memory but are never persisted, logged or retained;
// each user's DSH instance owns its own home and workspace.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import { pathToFileURL } from "node:url";

import { createAccountStore, validateAccountId } from "./accounts.mjs";
import { isAdmin } from "./admins.mjs";
import { loadConfig, normalizeConfig } from "./config.mjs";
import { FEEDBACK_BODY_LIMIT, Refusal, createFeedback } from "./feedback.mjs";
import {
  BusyError,
  StartError,
  createInstanceManager,
  helperController,
} from "./instances.mjs";
import {
  OAuthError,
  authorizationUrl,
  exchangeCode,
  fetchIdentity,
  pkcePair,
  randomToken,
} from "./oauth.mjs";
import { proxyHttp, proxyUpgrade } from "./proxy.mjs";
import { writeRuntimeEnv } from "./runtime-env.mjs";
import { createSessionStore, createStateCookie } from "./sessions.mjs";
import { allSettings, resetSetting, resolveSetting, setSetting } from "./settings.mjs";

const PROVIDER_LABEL = { github: "GitHub", google: "Google" };
const CSP =
  "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

function acceptsJson(req) {
  const header = String(req.headers?.accept || "");
  for (const part of header.split(",")) {
    const [type, ...params] = part.trim().split(";");
    if (type.toLowerCase() !== "application/json") continue;
    let quality = 1;
    for (const param of params) {
      const [key, value] = param.trim().split("=");
      if (key?.toLowerCase() === "q") quality = Number(value);
    }
    if (Number.isFinite(quality) && quality > 0) return true;
  }
  return false;
}

function adminWantsJson(req) {
  if (acceptsJson(req)) return true;
  const type = String(req.headers?.["content-type"] || "").split(";")[0].trim().toLowerCase();
  return type === "application/json";
}

function readControlBody(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers?.["content-type"] || "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json" && type !== "application/x-www-form-urlencoded") {
      if (typeof req.resume === "function") req.resume();
      reject(
        Object.assign(new Error("unsupported content type"), {
          code: "unsupported_media_type",
        }),
      );
      return;
    }
    const declared = Number(req.headers?.["content-length"]);
    if (Number.isFinite(declared) && declared > limit) {
      reject(Object.assign(new Error("request body is too large"), { code: "too_large" }));
      if (typeof req.resume === "function") req.resume();
      return;
    }
    const chunks = [];
    let size = 0;
    let settled = false;
    const settle = (error, value) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(value);
    };
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        settle(Object.assign(new Error("request body is too large"), { code: "too_large" }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        if (!text.trim()) {
          settle(null, {});
          return;
        }
        if (type === "application/json") {
          const parsed = JSON.parse(text);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("body must be an object");
          }
          settle(null, parsed);
          return;
        }
        const params = new URLSearchParams(text);
        const out = {};
        for (const [key, value] of params) out[key] = value;
        settle(null, out);
      } catch {
        settle(Object.assign(new Error("invalid request body"), { code: "invalid_body" }));
      }
    });
    req.on("error", (error) => settle(error));
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeNext(value) {
  const text = String(value || "/");
  if (!text.startsWith("/") || text.startsWith("//") || text.includes("\\")) return "/";
  if (/[\r\n]/.test(text)) return "/";
  if (
    text.startsWith("/login") ||
    text.startsWith("/logout") ||
    text.startsWith("/starting") ||
    text.startsWith("/oauth/")
  ) {
    return "/";
  }
  return text;
}

function isLoopback(address) {
  const text = String(address || "").toLowerCase();
  return text === "127.0.0.1" || text === "::1" || text === "::ffff:127.0.0.1";
}

function clientIp(req, trustedProxy) {
  const peer = req.socket?.remoteAddress || "";
  if (trustedProxy && isLoopback(peer)) {
    const real = String(req.headers?.["x-real-ip"] || "").trim();
    if (real) return real;
    const forwarded = String(req.headers?.["x-forwarded-for"] || "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (forwarded.length > 0) return forwarded[forwarded.length - 1];
  }
  return peer || "unknown";
}

function page({ title, body, status = 200, headers = {}, nonce = "", mainClass = "" }) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} — rhobuilder</title>
<style>
body{font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;display:grid;place-items:center;min-height:100vh;margin:0}
main{background:#111c33;border:1px solid #22314f;border-radius:14px;padding:28px;max-width:420px;width:calc(100% - 48px)}
main.wide{max-width:760px}
h1{font-size:20px;margin:0 0 10px}p{line-height:1.5;color:#b6c2d9}a{color:#2dd4bf}
a.button,button.button{display:block;width:100%;box-sizing:border-box;text-align:center;padding:11px 14px;margin-top:10px;border-radius:9px;background:#0f766e;color:#fff;text-decoration:none;font-weight:600;border:0;cursor:pointer;font:inherit}
table{width:100%;border-collapse:collapse;font-size:13px;margin-top:10px}th,td{text-align:left;padding:6px 4px;border-bottom:1px solid #22314f;vertical-align:top}th{color:#b6c2d9}
form.inline{display:inline-block;margin:4px 6px 0 0}form.inline button.button{display:inline-block;width:auto;padding:5px 9px;font-size:12px;margin-top:0}
.spinner{width:36px;height:36px;margin:18px auto;border:4px solid #22314f;border-top-color:#2dd4bf;border-radius:50%;animation:spin 1s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.badge{display:inline-block;padding:2px 9px;border-radius:999px;background:#f59e0b;color:#0f172a;font-size:13px;font-weight:600}
article{border:1px solid #22314f;border-radius:9px;padding:12px 14px;margin-top:10px}article.unread{border-color:#f59e0b}
article p{margin:0 0 6px;overflow-wrap:anywhere}article p.message{white-space:pre-wrap;color:#e2e8f0}
[hidden]{display:none!important}
</style>
</head>
<body><main${mainClass ? ` class="${escapeHtml(mainClass)}"` : ""}>${body}</main></body>
</html>`;
  return {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": CSP,
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      ...headers,
    },
    body: nonce ? html.replaceAll("{{nonce}}", escapeHtml(nonce)) : html,
  };
}

function loginPage(config, providers, next, errorCode) {
  const messages = {
    account_disabled: "This account has been disabled. Ask the server administrator to re-enable it.",
    identity_conflict:
      "This account cannot be linked automatically. Ask the server administrator to resolve it.",
    domain_not_allowed: "This account does not meet the studio's sign-in policy.",
    email_not_verified: "Your sign-in account needs a verified email address.",
    email_missing: "Your sign-in account did not provide an email address.",
    capacity: "A new studio cannot be created right now. Try again later.",
    provision: "We could not finish setting up your studio. Sign in again to retry.",
    state: "The sign-in request expired. Start again.",
    oauth: "Sign-in failed. Try again.",
  };
  const notice = errorCode && messages[errorCode] ? `<p role="alert">${messages[errorCode]}</p>` : "";
  const buttons = providers
    .map(
      (name) =>
        `<a class="button" href="/oauth/${encodeURIComponent(name)}/start?next=${encodeURIComponent(next)}">Sign in with ${escapeHtml(PROVIDER_LABEL[name] || name)}</a>`,
    )
    .join("");
  return page({
    title: "Sign in",
    body: `<h1>Sign in to rhobuilder</h1>${notice}<p>Use your ${escapeHtml(
      providers.map((name) => PROVIDER_LABEL[name] || name).join(" or "),
    )} account. Each account gets its own isolated studio and its own model-provider key.</p>${buttons}<p>New accounts are created automatically on first sign-in.</p>`,
  });
}

function plural(count, noun) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function feedbackNoticePage(unread, continueHref) {
  return page({
    title: "New feedback",
    body: `<h1>New feedback is waiting</h1><p role="status">You have <strong>${plural(unread, "unread message")}</strong> from the feedback form.</p><a class="button" href="/admin#feedback">Read feedback</a><p><a href="${escapeHtml(continueHref)}">Continue to the studio</a></p>`,
  });
}

function startingPage(config, next) {
  const nonce = randomBytes(18).toString("base64");
  const retryHref = `/starting/retry?next=${encodeURIComponent(next)}`;
  const body = `<div id="starting" data-next="${escapeHtml(next)}" data-timeout-ms="${escapeHtml(config.startTimeoutMs)}">
<h1>Starting your isolated studio…</h1>
<div class="spinner" aria-hidden="true"></div>
<p id="status-text" role="status">Your private workspace is starting. First launch can take a few seconds.</p>
<div id="actions" hidden>
<form method="post" action="${retryHref}"><button class="button" type="submit">Try again</button></form>
<p><a href="/login">Back to sign in</a></p>
</div>
</div>
<script nonce="{{nonce}}">
(() => {
  const root = document.getElementById("starting");
  if (!root) return;
  const rawNext = root.dataset.next || "/";
  const target = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";
  const timeoutMs = Number(root.dataset.timeoutMs) || 30000;
  const text = document.getElementById("status-text");
  const spinner = root.querySelector(".spinner");
  const actions = document.getElementById("actions");
  const started = Date.now();
  let stopped = false;
  let timer = null;
  function fail(message) {
    if (stopped) return;
    stopped = true;
    if (spinner) spinner.hidden = true;
    text.textContent = message;
    text.setAttribute("role", "alert");
    if (actions) actions.hidden = false;
  }
  async function poll() {
    if (stopped) return;
    if (Date.now() - started > timeoutMs + 2000) {
      fail("Your studio is taking longer than expected. Try again.");
      return;
    }
    const abort = new AbortController();
    const fetchTimer = setTimeout(() => abort.abort(), 5000);
    try {
      const response = await fetch("/rhobuilder/api/instance/status", {
        credentials: "same-origin",
        cache: "no-store",
        headers: { accept: "application/json" },
        signal: abort.signal,
      });
      if (response.status === 401 || response.status === 403) {
        stopped = true;
        window.location.replace("/login?next=" + encodeURIComponent(target));
        return;
      }
      if (!response.ok) throw new Error("status unavailable");
      const data = await response.json();
      if (stopped) return;
      if (data.phase === "ready") {
        stopped = true;
        window.location.replace(target);
        return;
      }
      if (data.phase === "error") {
        fail(typeof data.hint === "string" && data.hint
          ? data.hint
          : "Your studio did not start. Try again.");
        return;
      }
    } catch {
      if (Date.now() - started > timeoutMs + 2000) {
        fail("We could not reach the studio service. Try again.");
        return;
      }
    } finally {
      clearTimeout(fetchTimer);
    }
    if (!stopped) timer = setTimeout(poll, 500);
  }
  window.addEventListener("pagehide", () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  });
  poll();
})();
</script>`;
  return page({
    title: "Starting your studio",
    body,
    nonce,
    headers: {
      "content-security-policy": `${CSP}; script-src 'nonce-${nonce}'; connect-src 'self'`,
    },
  });
}

function jsonResponse(res, status, value, headers = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
}

function redirect(res, location, headers = {}) {
  res.writeHead(302, { location, "cache-control": "no-store", ...headers });
  res.end();
}

function redirect303(res, location, headers = {}) {
  res.writeHead(303, { location, "cache-control": "no-store", ...headers });
  res.end();
}

function rawResponse(socket, status, body) {
  const text = JSON.stringify(body);
  socket.write(
    `HTTP/1.1 ${status} ${http.STATUS_CODES[status] || "Error"}\r\ncontent-type: application/json\r\ncontent-length: ${Buffer.byteLength(text)}\r\nconnection: close\r\n\r\n${text}`,
  );
  socket.destroy();
}

export function createPublicServer(options) {
  const config = options.config;
  const now = options.now || (() => Date.now());
  const accountStore =
    options.accountStore ||
    createAccountStore({ file: config.accountsFile, now });
  const sessions =
    options.sessions ||
    createSessionStore({
      secret: config.sessionSecret,
      ttlMs: config.sessionTtlMs,
      now,
      db: accountStore.db,
    });
  const stateCookie =
    options.stateCookie ||
    createStateCookie({ secret: config.sessionSecret, now, ttlMs: config.oauthStateTtlMs });
  const controller =
    options.controller ||
    helperController({
      command: config.instance.helperCommand,
      timeoutMs: config.instance.helperTimeoutMs,
    });
  const instances =
    options.instances ||
    createInstanceManager({
      config,
      controller,
      exchange: options.exchange,
      probe: options.probe,
      now,
      sleep: options.sleep,
    });
  const feedback = options.feedback || createFeedback({ store: accountStore, now });
  const fetchImpl = options.fetchImpl || fetch;
  const logger = options.logger || console;
  // @state:SM-OAUTH-001
  const oauthStates = new Map();
  const loginHits = new Map();

  function pruneStates() {
    const at = now();
    for (const [key, value] of oauthStates) {
      if (value.expiresAt <= at) oauthStates.delete(key);
    }
    for (const [ip, hits] of loginHits) {
      const recent = hits.filter((time) => at - time < config.loginRateWindowMs);
      if (recent.length) loginHits.set(ip, recent);
      else loginHits.delete(ip);
    }
  }

  function loginAllowed(req) {
    pruneStates();
    const ip = clientIp(req, config.trustedProxy);
    const hits = loginHits.get(ip) || [];
    if (hits.length >= config.loginRateLimit) return false;
    hits.push(now());
    loginHits.set(ip, hits);
    return true;
  }

  function hostAllowed(req) {
    const host = String(req.headers?.host || "").toLowerCase();
    return host === config.authority.toLowerCase();
  }

  function originAllowed(req) {
    const origin = String(req.headers?.origin || "").toLowerCase();
    return origin === config.origin.toLowerCase();
  }

  function safeError(res, req, status, message, kind = "error") {
    if (acceptsJson(req) || String(req.url || "").startsWith("/rhobuilder/api/")) {
      jsonResponse(res, status, { ok: false, kind, error: message });
    } else {
      const result = page({
        title: "Studio unavailable",
        body: `<h1>Studio unavailable</h1><p>${escapeHtml(message)}</p><p><a href="/login">Sign in again</a></p>`,
        status,
      });
      res.writeHead(status, result.headers);
      res.end(result.body);
    }
  }

  function authFailureResponse(req, res, session) {
    if (session) sessions.destroy(session.id);
    const api = String(req.url || "").startsWith("/rhobuilder/api/") || acceptsJson(req);
    if (!api && ["GET", "HEAD"].includes(req.method)) {
      const next = sanitizeNext(req.url || "/");
      redirect(res, `/login?next=${encodeURIComponent(next)}`);
      return;
    }
    jsonResponse(res, 401, {
      schema: "rhobuilder.session/v1",
      ok: false,
      signedIn: false,
      code: "signed-out",
      error: "Sign in again to continue.",
      environment: "public",
      signIn: "oauth",
      accountUrl: `${config.origin}/login`,
    });
  }

  // @state:SM-IDENT-001
  function sessionOrReject(req, res, nextOverride = null) {
    if (!originAllowed(req) && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      safeError(res, req, 403, "origin refused", "origin");
      return null;
    }
    const session = sessions.read(req);
    if (!session) {
      if (String(req.url || "").startsWith("/rhobuilder/api/") || acceptsJson(req)) {
        jsonResponse(res, 401, {
          schema: "rhobuilder.studio-health/v1",
          ok: false,
          signedIn: false,
          code: "signed-out",
          error: "sign in required",
          environment: "public",
          signIn: "oauth",
          accountUrl: `${config.origin}/login`,
        });
      } else if (["GET", "HEAD"].includes(req.method)) {
        const next = nextOverride ?? sanitizeNext(req.url || "/");
        redirect(res, `/login?next=${encodeURIComponent(next)}`);
      } else {
        jsonResponse(res, 401, { ok: false, code: "signed-out", error: "sign in required" });
      }
      return null;
    }
    const account = accountStore.get(session.userId);
    if (!account || account.status !== "active") {
      sessions.destroy(session.id);
      safeError(res, req, 403, "this account is no longer active", "account");
      return null;
    }
    if (session.epoch !== account.epoch) {
      sessions.destroy(session.id);
      if (String(req.url || "").startsWith("/rhobuilder/api/") || acceptsJson(req)) {
        jsonResponse(res, 401, {
          schema: "rhobuilder.session/v1",
          ok: false,
          signedIn: false,
          code: "signed-out",
          error: "Sign in again to continue.",
          environment: "public",
          signIn: "oauth",
          accountUrl: `${config.origin}/login`,
        });
      } else {
        redirect(
          res,
          `/login?next=${encodeURIComponent(
            nextOverride ?? sanitizeNext(req.url || "/"),
          )}`,
        );
      }
      return null;
    }
    return { session, user: account };
  }

  function startingEnabled() {
    return resolveSetting(accountStore, config, "startingInterstitial").value;
  }

  function studioLanding(next) {
    return startingEnabled() ? `/starting?next=${encodeURIComponent(next)}` : sanitizeNext(next);
  }

  function adminAccountList() {
    return accountStore.list().map((account) => ({
      id: account.id,
      email: account.email,
      provider: account.provider,
      status: account.status,
      enabled: account.enabled,
      port: account.port,
      subjectBound: Boolean(account.subject),
      createdAt: account.createdAt,
      lastLoginAt: account.lastLoginAt,
    }));
  }

  function formatTimestamp(value) {
    if (!Number.isFinite(value)) return "-";
    try {
      return new Date(value).toISOString();
    } catch {
      return "-";
    }
  }

  function adminActionForm(action, id, label) {
    return `<form class="inline" method="post" action="/rhobuilder/api/admin/accounts/${action}"><input type="hidden" name="id" value="${escapeHtml(id)}"><button class="button" type="submit">${escapeHtml(label)}</button></form>`;
  }

  function feedbackActionForm(action, id, label) {
    return `<form class="inline" method="post" action="/rhobuilder/api/admin/feedback/${action}"><input type="hidden" name="id" value="${id}"><button class="button" type="submit">${label}</button></form>`;
  }

  function feedbackSection() {
    const { total, unread } = accountStore.feedbackCounts();
    const entries = accountStore.listFeedback();
    const articles = entries
      .map((entry) => {
        const reply = `mailto:${encodeURIComponent(entry.email).replace("%40", "@")}?subject=${encodeURIComponent("Your rhobuilder feedback")}`;
        return `<article${entry.readAt === null ? ' class="unread"' : ""}><p>${entry.readAt === null ? '<span class="badge">New</span> ' : ""}<strong>${escapeHtml(entry.name)}</strong> · <a href="${escapeHtml(reply)}">${escapeHtml(entry.email)}</a> · ${escapeHtml(formatTimestamp(entry.createdAt))}</p><p class="message">${escapeHtml(entry.message)}</p>${entry.readAt === null ? feedbackActionForm("read", entry.id, "Mark as read") : ""}${feedbackActionForm("remove", entry.id, "Delete")}</article>`;
      })
      .join("");
    const shown =
      total > entries.length
        ? `<p>Showing ${entries.length} of ${total} messages. Delete old messages to see the rest.</p>`
        : "";
    return `<h2 id="feedback">Feedback${unread ? ` <span class="badge" role="status">${unread} new</span>` : ""}</h2>${shown}${articles || "<p>No feedback yet.</p>"}`;
  }

  function adminPage(context, errorCode) {
    const messages = {
      self_action_refused: "You cannot disable or remove your own admin account.",
      invalid_id: "That account id is not valid.",
      not_found: "That account no longer exists.",
      feedback_not_found: "That message was already deleted.",
      invalid_setting: "That launch setting value is not valid.",
      admin_error: "The admin request could not be completed.",
    };
    const notice = errorCode
      ? `<p role="alert">${escapeHtml(messages[errorCode] || messages.admin_error)}</p>`
      : "";
    const settings = allSettings(accountStore, config);
    const toggle = settings.startingInterstitial;
    const rows = adminAccountList()
      .map((account) => {
        const self = account.id === context.user.id;
        const actions = self
          ? "<span>Current account</span>"
          : [
              account.enabled
                ? adminActionForm("disable", account.id, "Disable")
                : adminActionForm("enable", account.id, "Enable"),
              adminActionForm("remove", account.id, "Remove"),
            ].join("");
        return `<tr><td>${escapeHtml(account.id)}${self ? " (you)" : ""}</td><td>${escapeHtml(account.email)}</td><td>${escapeHtml(account.provider)}</td><td>${escapeHtml(account.status)}</td><td>${escapeHtml(account.port)}</td><td>${escapeHtml(formatTimestamp(account.lastLoginAt))}</td><td>${actions}</td></tr>`;
      })
      .join("");
    const settingsForms = `<form class="inline" method="post" action="/rhobuilder/api/admin/settings"><input type="hidden" name="key" value="startingInterstitial"><input type="hidden" name="value" value="${toggle.value ? "false" : "true"}"><button class="button" type="submit">${toggle.value ? "Disable" : "Enable"} starting interstitial</button></form>${
      toggle.source === "override"
        ? `<form class="inline" method="post" action="/rhobuilder/api/admin/settings"><input type="hidden" name="key" value="startingInterstitial"><input type="hidden" name="reset" value="1"><button class="button" type="submit">Use config default</button></form>`
        : ""
    }`;
    const body = `<h1>Server administration</h1>${notice}<p>Signed in as ${escapeHtml(context.user.email)}. Admin rights come from the server's public config.</p>${feedbackSection()}<h2>Launch settings</h2><p>Starting interstitial: <strong>${toggle.value ? "enabled" : "disabled"}</strong> (${toggle.source === "override" ? "runtime override" : "config default"}).</p>${settingsForms}<h2>Accounts</h2><table><thead><tr><th>Account</th><th>Email</th><th>Provider</th><th>Status</th><th>Port</th><th>Last login</th><th>Actions</th></tr></thead><tbody>${rows || `<tr><td colspan="7">No accounts.</td></tr>`}</tbody></table>`;
    return page({ title: "Server administration", body, mainClass: "wide" });
  }

  function respondAdmin(req, res, status, payload) {
    if (adminWantsJson(req)) {
      jsonResponse(res, status, payload);
      return;
    }
    if (status >= 400) {
      redirect303(res, `/admin?error=${encodeURIComponent(payload.code || "admin_error")}`);
      return;
    }
    redirect303(res, "/admin");
  }

  async function readAdminBody(req, res) {
    try {
      return await readControlBody(req);
    } catch (error) {
      const status =
        error?.code === "too_large"
          ? 413
          : error?.code === "unsupported_media_type"
            ? 415
            : 400;
      respondAdmin(req, res, status, {
        ok: false,
        code: error?.code || "invalid_body",
        error: error?.message || "invalid request body",
      });
      return null;
    }
  }

  async function handleModeration(req, res, action) {
    if (req.method !== "POST") {
      jsonResponse(res, 405, { ok: false, error: "use POST" }, { allow: "POST" });
      return;
    }
    const context = sessionOrReject(req, res);
    if (!context) return;
    if (!isAdmin(config, context.user)) {
      if (typeof req.resume === "function") req.resume();
      jsonResponse(res, 403, { ok: false, code: "forbidden", error: "admin access required" });
      return;
    }
    const body = await readAdminBody(req, res);
    if (!body) return;
    const id = typeof body.id === "string" ? body.id.trim() : "";
    try {
      validateAccountId(id);
    } catch {
      respondAdmin(req, res, 400, {
        ok: false,
        code: "invalid_id",
        error: "invalid account id",
      });
      return;
    }
    if (id === context.user.id) {
      respondAdmin(req, res, 409, {
        ok: false,
        code: "self_action_refused",
        error: "you cannot change your own admin account",
      });
      return;
    }
    if (!accountStore.get(id)) {
      respondAdmin(req, res, 404, {
        ok: false,
        code: "not_found",
        error: "account not found",
      });
      return;
    }
    let stopped = "not-needed";
    if (action === "enable") {
      accountStore.setStatus(id, "active");
    } else {
      if (action === "disable") accountStore.setStatus(id, "disabled");
      else accountStore.remove(id);
      try {
        await instances.stop(id);
        stopped = "stopped";
      } catch (failure) {
        stopped = "stop-failed";
        logger.error(
          `public admin stop failed (user=${id}): ${failure?.message || failure}`,
        );
      }
    }
    const payload = {
      schema: "rhobuilder.admin-account/v1",
      ok: true,
      action,
      id,
      stopped,
    };
    if (action !== "remove") {
      const after = accountStore.get(id);
      payload.status = after?.status ?? null;
      payload.enabled = after?.enabled ?? false;
    }
    logger.info(
      `public admin action (actor=${context.user.id}, action=${action}, target=${id}, stopped=${stopped})`,
    );
    respondAdmin(req, res, 200, payload);
  }

  async function handleSettingsUpdate(req, res) {
    if (req.method !== "POST") {
      jsonResponse(res, 405, { ok: false, error: "use POST" }, { allow: "POST" });
      return;
    }
    const context = sessionOrReject(req, res);
    if (!context) return;
    if (!isAdmin(config, context.user)) {
      if (typeof req.resume === "function") req.resume();
      jsonResponse(res, 403, { ok: false, code: "forbidden", error: "admin access required" });
      return;
    }
    const body = await readAdminBody(req, res);
    if (!body) return;
    const key = typeof body.key === "string" ? body.key : "";
    const reset = body.reset === true || body.reset === "1" || body.reset === "true";
    let resolved;
    try {
      resolved = reset
        ? resetSetting(accountStore, config, key)
        : setSetting(accountStore, config, key, body.value);
    } catch (error) {
      respondAdmin(req, res, 400, {
        ok: false,
        code: "invalid_setting",
        error: error?.message || "invalid setting",
      });
      return;
    }
    logger.info(
      `public admin setting (actor=${context.user.id}, key=${resolved.key}, value=${resolved.value}, source=${resolved.source})`,
    );
    respondAdmin(req, res, 200, {
      schema: "rhobuilder.admin-settings/v1",
      ok: true,
      key: resolved.key,
      value: resolved.value,
      source: resolved.source,
    });
  }

  async function handleFeedbackAction(req, res, action) {
    if (req.method !== "POST") {
      jsonResponse(res, 405, { ok: false, error: "use POST" }, { allow: "POST" });
      return;
    }
    const context = sessionOrReject(req, res);
    if (!context) return;
    if (!isAdmin(config, context.user)) {
      if (typeof req.resume === "function") req.resume();
      jsonResponse(res, 403, { ok: false, code: "forbidden", error: "admin access required" });
      return;
    }
    const body = await readAdminBody(req, res);
    if (!body) return;
    const id = Number(body.id);
    const done =
      Number.isSafeInteger(id) &&
      id > 0 &&
      (action === "read" ? accountStore.markFeedbackRead(id) : accountStore.removeFeedback(id));
    if (!done) {
      respondAdmin(req, res, 404, {
        ok: false,
        code: "feedback_not_found",
        error: "feedback message not found",
      });
      return;
    }
    logger.info(`public admin feedback (actor=${context.user.id}, action=${action}, id=${id})`);
    respondAdmin(req, res, 200, { schema: "rhobuilder.admin-feedback/v1", ok: true, action, id });
  }

  // Public and cookie-free: studios on other origins, including local ones, post here.
  async function handleFeedbackApi(req, res, pathname) {
    const headers = { "access-control-allow-origin": "*", "x-content-type-options": "nosniff" };
    try {
      if (pathname === "/feedback-api/challenge" && req.method === "GET") {
        jsonResponse(res, 200, feedback.challenge(), headers);
      } else if (pathname === "/feedback-api/send" && req.method === "POST") {
        const fields = await readControlBody(req, FEEDBACK_BODY_LIMIT);
        await feedback.submit(fields, clientIp(req, config.trustedProxy));
        jsonResponse(res, 200, { ok: true }, headers);
      } else {
        if (typeof req.resume === "function") req.resume();
        jsonResponse(res, 404, { ok: false, error: "Not found." }, headers);
      }
    } catch (error) {
      if (!(error instanceof Refusal)) {
        logger.error(`public feedback failed (code=${error?.code || "error"})`);
      }
      const status =
        error instanceof Refusal
          ? error.status
          : { too_large: 413, unsupported_media_type: 415, invalid_body: 400 }[error?.code] || 500;
      jsonResponse(
        res,
        status,
        { ok: false, error: error instanceof Refusal ? error.message : "Your feedback was not sent." },
        headers,
      );
    }
  }

  function identityPolicyError(identity) {
    if (!identity?.emailVerified) return "email_not_verified";
    const email = String(identity?.email || "").trim().toLowerCase();
    if (!email) return "email_missing";
    if (config.allowedDomains.length > 0) {
      const domain = email.slice(email.lastIndexOf("@") + 1);
      if (!config.allowedDomains.includes(domain)) return "domain_not_allowed";
    }
    return null;
  }

  async function handle(req, res) {
    pruneStates();
    const url = new URL(req.url || "/", "http://public.invalid");
    const pathname = url.pathname;

    if (!hostAllowed(req)) {
      jsonResponse(res, 400, { ok: false, error: "unexpected Host header" });
      return;
    }
    if (pathname === "/healthz" && req.method === "GET") {
      jsonResponse(res, 200, { ok: true, service: "rhobuilder-public" });
      return;
    }

    if (pathname.startsWith("/feedback-api/")) {
      await handleFeedbackApi(req, res, pathname);
      return;
    }

    if (pathname === "/login" && req.method === "GET") {
      if (sessions.read(req)) {
        redirect(res, "/");
        return;
      }
      const next = sanitizeNext(url.searchParams.get("next"));
      const errorCode = url.searchParams.get("error") || "";
      const result = loginPage(config, Object.keys(config.oauth), next, errorCode);
      res.writeHead(result.status, result.headers);
      res.end(result.body);
      return;
    }

    if (pathname === "/starting" || pathname === "/starting/retry") {
      const retry = pathname === "/starting/retry";
      if (retry ? req.method !== "POST" : req.method !== "GET") {
        jsonResponse(
          res,
          405,
          { ok: false, error: retry ? "use POST" : "use GET" },
          { allow: retry ? "POST" : "GET" },
        );
        return;
      }
      if (retry && !originAllowed(req)) {
        safeError(res, req, 403, "origin refused", "origin");
        return;
      }
      if (typeof req.resume === "function") req.resume();
      const next = sanitizeNext(url.searchParams.get("next"));
      const context = sessionOrReject(req, res, next);
      if (!context) return;
      if (!startingEnabled()) {
        if (retry) redirect303(res, next);
        else redirect(res, next);
        return;
      }
      void instances.prepare(context.user, { retry });
      if (retry) {
        redirect303(res, `/starting?next=${encodeURIComponent(next)}`);
        return;
      }
      const result = startingPage(config, next);
      res.writeHead(result.status, result.headers);
      res.end(result.body);
      return;
    }

    const oauthMatch = pathname.match(/^\/oauth\/([a-z]+)\/(start|callback)$/);
    if (oauthMatch) {
      const [, providerName, stage] = oauthMatch;
      const provider = config.oauth[providerName];
      if (!provider) {
        safeError(res, req, 404, "unknown sign-in provider", "provider");
        return;
      }
      if (stage === "start" && req.method === "GET") {
        if (!loginAllowed(req)) {
          safeError(res, req, 429, "too many sign-in attempts; try again shortly", "rate");
          return;
        }
        const state = randomToken(24);
        const { verifier, challenge } = pkcePair();
        const next = sanitizeNext(url.searchParams.get("next"));
        oauthStates.set(state, {
          provider: providerName,
          verifier,
          next,
          expiresAt: now() + config.oauthStateTtlMs,
        });
        const href = authorizationUrl(provider, { state, challenge });
        redirect(res, href, {
          "set-cookie": stateCookie.issue(`${providerName}:${state}`, {
            secure: config.secureCookies,
          }),
        });
        return;
      }
      if (stage === "callback" && req.method === "GET") {
        const state = String(url.searchParams.get("state") || "");
        const code = String(url.searchParams.get("code") || "");
        const error = url.searchParams.get("error");
        const pending = oauthStates.get(state);
        oauthStates.delete(state);
        const bound = stateCookie.read(req);
        if (
          error ||
          !state ||
          !code ||
          !pending ||
          pending.expiresAt <= now() ||
          pending.provider !== providerName ||
          bound !== `${providerName}:${state}`
        ) {
          const target = `/login?error=${error ? "oauth" : "state"}`;
          redirect(res, target, {
            "set-cookie": stateCookie.clear({ secure: config.secureCookies }),
          });
          return;
        }
        const clearState = stateCookie.clear({ secure: config.secureCookies });
        let identity;
        try {
          const accessToken = await exchangeCode(provider, {
            code,
            verifier: pending.verifier,
            fetchImpl,
          });
          identity = await fetchIdentity(provider, { accessToken, fetchImpl });
        } catch (failure) {
          logger.error(
            `public sign-in failed (provider=${providerName}, code=${failure?.code || "error"})`,
          );
          redirect(res, "/login?error=oauth", { "set-cookie": clearState });
          return;
        }
        const policyError = identityPolicyError(identity);
        if (policyError) {
          logger.warn(
            `public sign-in refused (provider=${providerName}, reason=${policyError})`,
          );
          redirect(res, `/login?error=${policyError}`, { "set-cookie": clearState });
          return;
        }
        let admitted;
        try {
          admitted = accountStore.admit(identity, { portRange: config.portRange });
        } catch (failure) {
          logger.error(`public account admission failed: ${failure?.message || failure}`);
          admitted = { account: null, reason: "provision" };
        }
        if (!admitted.account) {
          const codeName = [
            "account_disabled",
            "identity_conflict",
            "domain_not_allowed",
            "email_not_verified",
            "email_missing",
            "capacity",
            "oauth",
          ].includes(admitted.reason)
            ? admitted.reason
            : "provision";
          logger.warn(
            `public sign-in refused (provider=${providerName}, reason=${admitted.reason || "provision"})`,
          );
          redirect(res, `/login?error=${codeName}`, { "set-cookie": clearState });
          return;
        }
        const account = admitted.account;
        try {
          writeRuntimeEnv(account, config);
        } catch (failure) {
          logger.error(`public runtime config failed: ${failure?.message || failure}`);
          redirect(res, "/login?error=provision", { "set-cookie": clearState });
          return;
        }
        // @state:SM-OAUTH-002
        const session = sessions.create(account.id, account.epoch);
        logger.info(
          `public sign-in accepted (user=${account.id}, provider=${providerName}${admitted.created ? ", created" : ""})`,
        );
        const waiting =
          isAdmin(config, account) &&
          !pending.next.startsWith("/admin") &&
          accountStore.feedbackCounts().unread > 0;
        const landing = waiting
          ? `/admin/new-feedback?next=${encodeURIComponent(pending.next)}`
          : studioLanding(pending.next);
        redirect(res, landing, {
          "set-cookie": [
            clearState,
            sessions.cookie(session, { secure: config.secureCookies }),
          ],
        });
        return;
      }
    }

    if (
      pathname === "/logout" ||
      pathname === "/rhobuilder/api/session/sign-out"
    ) {
      if (req.method !== "POST") {
        jsonResponse(res, 405, { ok: false, error: "use POST" }, { allow: "POST" });
        return;
      }
      if (!originAllowed(req)) {
        safeError(res, req, 403, "origin refused", "origin");
        return;
      }
      if (typeof req.resume === "function") req.resume();
      const session = sessions.read(req);
      if (session) sessions.destroy(session.id);
      else sessions.destroyRequest(req);
      // @state:SM-SESS-002
      if (session && sessions.countForUser(session.userId) === 0) {
        void Promise.resolve(instances.stop(session.userId)).catch((failure) => {
          logger.error(`public instance stop after sign-out failed: ${failure?.message || failure}`);
        });
      }
      const clear = sessions.clearCookie({ secure: config.secureCookies });
      if (pathname === "/rhobuilder/api/session/sign-out" && acceptsJson(req)) {
        jsonResponse(
          res,
          200,
          {
            schema: "rhobuilder.session/v1",
            ok: true,
            signedOut: true,
            environment: "public",
            signIn: "oauth",
            accountUrl: `${config.origin}/login`,
          },
          { "set-cookie": clear },
        );
        return;
      }
      redirect303(res, "/login", { "set-cookie": clear });
      return;
    }

    if (pathname === "/admin") {
      if (req.method !== "GET") {
        jsonResponse(res, 405, { ok: false, error: "use GET" }, { allow: "GET" });
        return;
      }
      const context = sessionOrReject(req, res, "/admin");
      if (!context) return;
      if (!isAdmin(config, context.user)) {
        const result = page({
          title: "Server administration",
          body: `<h1>Server administration</h1><p>You do not have admin access.</p><p><a href="/">Back to the studio</a></p>`,
          status: 403,
        });
        res.writeHead(result.status, result.headers);
        res.end(result.body);
        return;
      }
      const result = adminPage(context, url.searchParams.get("error") || "");
      res.writeHead(result.status, result.headers);
      res.end(result.body);
      return;
    }

    // Shown once after an admin signs in while unread feedback is waiting.
    if (pathname === "/admin/new-feedback") {
      if (req.method !== "GET") {
        jsonResponse(res, 405, { ok: false, error: "use GET" }, { allow: "GET" });
        return;
      }
      const next = sanitizeNext(url.searchParams.get("next"));
      const context = sessionOrReject(req, res, next);
      if (!context) return;
      const { unread } = accountStore.feedbackCounts();
      if (!isAdmin(config, context.user) || unread === 0) {
        redirect(res, studioLanding(next));
        return;
      }
      const result = feedbackNoticePage(unread, studioLanding(next));
      res.writeHead(result.status, result.headers);
      res.end(result.body);
      return;
    }

    if (pathname === "/rhobuilder/api/admin/feedback") {
      if (req.method !== "GET") {
        jsonResponse(res, 405, { ok: false, error: "use GET" }, { allow: "GET" });
        return;
      }
      const context = sessionOrReject(req, res);
      if (!context) return;
      if (!isAdmin(config, context.user)) {
        jsonResponse(res, 403, { ok: false, code: "forbidden", error: "admin access required" });
        return;
      }
      jsonResponse(res, 200, {
        schema: "rhobuilder.admin-feedback/v1",
        ok: true,
        ...accountStore.feedbackCounts(),
        feedback: accountStore.listFeedback(),
      });
      return;
    }

    if (pathname === "/rhobuilder/api/admin/feedback/read") {
      await handleFeedbackAction(req, res, "read");
      return;
    }

    if (pathname === "/rhobuilder/api/admin/feedback/remove") {
      await handleFeedbackAction(req, res, "remove");
      return;
    }

    if (pathname === "/rhobuilder/api/admin/accounts") {
      if (req.method !== "GET") {
        jsonResponse(res, 405, { ok: false, error: "use GET" }, { allow: "GET" });
        return;
      }
      const context = sessionOrReject(req, res);
      if (!context) return;
      if (!isAdmin(config, context.user)) {
        jsonResponse(res, 403, {
          ok: false,
          code: "forbidden",
          error: "admin access required",
        });
        return;
      }
      jsonResponse(res, 200, {
        schema: "rhobuilder.admin-accounts/v1",
        ok: true,
        accounts: adminAccountList(),
      });
      return;
    }

    if (pathname === "/rhobuilder/api/admin/accounts/disable") {
      await handleModeration(req, res, "disable");
      return;
    }

    if (pathname === "/rhobuilder/api/admin/accounts/enable") {
      await handleModeration(req, res, "enable");
      return;
    }

    if (pathname === "/rhobuilder/api/admin/accounts/remove") {
      await handleModeration(req, res, "remove");
      return;
    }

    if (pathname === "/rhobuilder/api/admin/settings") {
      if (req.method === "GET") {
        const context = sessionOrReject(req, res);
        if (!context) return;
        if (!isAdmin(config, context.user)) {
          jsonResponse(res, 403, {
            ok: false,
            code: "forbidden",
            error: "admin access required",
          });
          return;
        }
        jsonResponse(res, 200, {
          schema: "rhobuilder.admin-settings/v1",
          ok: true,
          settings: allSettings(accountStore, config),
        });
        return;
      }
      await handleSettingsUpdate(req, res);
      return;
    }

    if (pathname === "/rhobuilder/api/instance/status") {
      if (req.method !== "GET") {
        jsonResponse(res, 405, { ok: false, error: "use GET" }, { allow: "GET" });
        return;
      }
      const context = sessionOrReject(req, res);
      if (!context) return;
      void instances.prepare(context.user);
      const snapshot = instances.status(context.user);
      jsonResponse(res, 200, {
        schema: "rhobuilder.instance-status/v1",
        ok: true,
        phase: snapshot.phase,
        hint: snapshot.hint,
        retryable: snapshot.retryable,
      });
      return;
    }

    const context = sessionOrReject(req, res);
    if (!context) return;
    const { user } = context;

    let lease;
    try {
      lease = await instances.acquire(user);
    } catch (failure) {
      if (failure instanceof BusyError) {
        safeError(res, req, 503, failure.message, "busy");
      } else if (failure instanceof StartError) {
        safeError(res, req, 502, "the studio instance did not start; try again", "start");
      } else {
        safeError(res, req, 502, "the studio instance is unavailable", "start");
      }
      return;
    }
    try {
      await proxyHttp({
        port: lease.port,
        cookie: lease.cookie,
        authority: config.authority,
        req,
        res,
        maxBodyBytes: config.maxBodyBytes,
        reauth: () => instances.reauth(user, lease),
        onAuthFailure: (failureReq, failureRes) => {
          authFailureResponse(failureReq, failureRes, context.session);
        },
      });
    } finally {
      lease.release();
    }
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((failure) => {
      logger.error(`public control plane error: ${failure?.message || failure}`);
      if (!res.headersSent) jsonResponse(res, 500, { ok: false, error: "gateway error" });
      else res.destroy();
    });
  });
  const sockets = new Set();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  server.on("upgrade", (req, socket, head) => {
    void (async () => {
      if (!hostAllowed(req)) {
        rawResponse(socket, 400, { ok: false, error: "unexpected Host header" });
        return;
      }
      if (!originAllowed(req)) {
        rawResponse(socket, 403, { ok: false, error: "origin refused" });
        return;
      }
      const session = sessions.read(req);
      if (!session) {
        rawResponse(socket, 401, { ok: false, code: "signed-out" });
        return;
      }
      const account = accountStore.get(session.userId);
      if (!account || account.status !== "active") {
        sessions.destroy(session.id);
        rawResponse(socket, 403, { ok: false, error: "account inactive" });
        return;
      }
      if (session.epoch !== account.epoch) {
        sessions.destroy(session.id);
        rawResponse(socket, 401, { ok: false, code: "signed-out", error: "sign in again" });
        return;
      }
      const user = account;
      let lease;
      try {
        lease = await instances.acquire(user);
      } catch (failure) {
        rawResponse(socket, failure instanceof BusyError ? 503 : 502, {
          ok: false,
          error: "studio unavailable",
        });
        return;
      }
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        lease.release();
      };
      try {
        proxyUpgrade({
          port: lease.port,
          cookie: lease.cookie,
          authority: config.authority,
          req,
          socket,
          head,
          onClose: release,
          onAuthFailure: () => {
            if (session) sessions.destroy(session.id);
          },
        });
      } catch {
        release();
        socket.destroy();
      }
    })().catch(() => socket.destroy());
  });

  // @state:SM-SESS-003
  // @state:SM-SESS-004
  async function reconcileStartup() {
    for (const account of accountStore.list()) {
      if (instances.stopDetached) await instances.stopDetached(account.id);
      else if (instances.stop) await instances.stop(account.id);
    }
  }

  async function reconcilePresence() {
    await instances.sweep();
    for (const session of sessions.all()) {
      const account = accountStore.get(session.userId);
      if (
        !account ||
        account.status !== "active" ||
        session.epoch !== account.epoch
      ) {
        sessions.destroyForUser(session.userId);
      }
    }
    for (const userId of instances.activeUserIds?.() || []) {
      // Re-read presence immediately before marking the stop so a session created after a
      // snapshot wins; requestStop marks the record synchronously.
      if (sessions.activeUserIds().has(userId)) continue;
      await instances.stop(userId);
    }
  }

  const sweepMs = 30_000;
  const timer = setInterval(() => {
    void reconcilePresence().catch((failure) => {
      logger.error(`public instance sweep failed: ${failure?.message || failure}`);
    });
  }, sweepMs);
  timer.unref?.();

  return {
    server,
    config,
    sessions,
    instances,
    accountStore,
    reconcileStartup,
    reconcilePresence,
    async close() {
      clearInterval(timer);
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
      await instances.stopAll?.();
    },
  };
}

export async function startFromConfig(path, env = process.env) {
  const raw = JSON.parse(readFileSync(path, "utf8"));
  const config = normalizeConfig(raw, env);
  const app = createPublicServer({ config });
  await app.reconcileStartup();
  await new Promise((resolve, reject) => {
    app.server.once("error", reject);
    app.server.listen(config.listen.port, config.listen.host, resolve);
  });
  return app;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const index = process.argv.indexOf("--config");
  const path = index >= 0 ? process.argv[index + 1] : "/etc/rhobuilder/public.json";
  if (!path) {
    console.error("rhobuilder-public: --config <path> is required");
    process.exit(2);
  }
  startFromConfig(path)
    .then((app) => {
      const { host, port } = app.config.listen;
      console.log(
        `rhobuilder-public: listening on http://${host}:${port} for ${app.config.origin}`,
      );
    })
    .catch((failure) => {
      console.error(`rhobuilder-public: ${failure.message}`);
      process.exit(1);
    });
}
