// Signed browser session cookie and in-memory session store for the public control plane.
// Sessions live only in the control plane; DSH auth cookies stay server-side.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "rb_public_session";

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || "").split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (!name || name in out) continue;
    try {
      out[name] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      out[name] = part.slice(index + 1).trim();
    }
  }
  return out;
}

export function serializeCookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path || "/"}`);
  if (options.maxAge !== undefined) parts.push(`Max-Age=${Math.floor(options.maxAge)}`);
  if (options.expires) parts.push(`Expires=${options.expires.toUTCString()}`);
  if (options.httpOnly !== false) parts.push("HttpOnly");
  parts.push(`SameSite=${options.sameSite || "Lax"}`);
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}

export function signValue(value, secret) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function verifySigned(token, secret) {
  const text = String(token || "");
  const index = text.lastIndexOf(".");
  if (index <= 0) return null;
  const value = text.slice(0, index);
  const signature = text.slice(index + 1);
  const expected = signValue(value, secret);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return value;
}

function signedToken(value, secret) {
  return `${value}.${signValue(value, secret)}`;
}

export function createSessionStore({
  secret,
  ttlMs,
  now = () => Date.now(),
  idFactory = () => randomBytes(24).toString("hex"),
}) {
  const sessions = new Map();

  function prune() {
    const at = now();
    for (const [id, session] of sessions) {
      if (session.expiresAt <= at) sessions.delete(id);
    }
  }

  function readFromCookies(cookies) {
    prune();
    const raw = cookies?.[SESSION_COOKIE];
    if (!raw) return null;
    const id = verifySigned(raw, secret);
    if (!id) return null;
    const session = sessions.get(id);
    if (!session || session.expiresAt <= now()) return null;
    return { ...session, id };
  }

  return {
    cookieName: SESSION_COOKIE,
    create(userId, epoch = 0) {
      prune();
      const id = idFactory();
      const at = now();
      const session = { id, userId, epoch, createdAt: at, expiresAt: at + ttlMs };
      sessions.set(id, session);
      return { ...session };
    },
    read(req) {
      return readFromCookies(parseCookies(req?.headers?.cookie));
    },
    readCookies(cookies) {
      return readFromCookies(cookies);
    },
    destroy(id) {
      return sessions.delete(id);
    },
    destroyRequest(req) {
      const session = readFromCookies(parseCookies(req?.headers?.cookie));
      if (!session) return false;
      return sessions.delete(session.id);
    },
    cookie(session, { secure = true } = {}) {
      const maxAge = Math.max(0, Math.floor((session.expiresAt - now()) / 1000));
      return serializeCookie(SESSION_COOKIE, signedToken(session.id, secret), {
        maxAge,
        expires: new Date(session.expiresAt),
        httpOnly: true,
        sameSite: "Lax",
        secure,
      });
    },
    clearCookie({ secure = true } = {}) {
      return serializeCookie(SESSION_COOKIE, "", {
        maxAge: 0,
        expires: new Date(0),
        httpOnly: true,
        sameSite: "Lax",
        secure,
      });
    },
    count() {
      prune();
      return sessions.size;
    },
    // @state:SM-SESS-001
    countForUser(userId) {
      prune();
      let count = 0;
      for (const session of sessions.values()) {
        if (session.userId === userId) count += 1;
      }
      return count;
    },
    activeUserIds() {
      prune();
      return new Set([...sessions.values()].map((session) => session.userId));
    },
    all() {
      prune();
      return [...sessions.values()].map((session) => ({ ...session }));
    },
    clear() {
      sessions.clear();
    },
  };
}

// Short-lived signed values (OAuth state binding) without a server store.
export function createStateCookie({ secret, now = () => Date.now(), ttlMs = 600_000 }) {
  const name = "rb_oauth_state";
  return {
    name,
    issue(value, { secure = true } = {}) {
      const payload = Buffer.from(
        JSON.stringify({ value, expiresAt: now() + ttlMs }),
      ).toString("base64url");
      return serializeCookie(name, signedToken(payload, secret), {
        maxAge: Math.floor(ttlMs / 1000),
        expires: new Date(now() + ttlMs),
        httpOnly: true,
        sameSite: "Lax",
        path: "/oauth",
        secure,
      });
    },
    read(req) {
      const raw = parseCookies(req?.headers?.cookie)[name];
      if (!raw) return null;
      const payload = verifySigned(raw, secret);
      if (!payload) return null;
      try {
        const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
        if (!parsed || typeof parsed.value !== "string") return null;
        if (Number(parsed.expiresAt) <= now()) return null;
        return parsed.value;
      } catch {
        return null;
      }
    },
    clear({ secure = true } = {}) {
      return serializeCookie(name, "", {
        maxAge: 0,
        expires: new Date(0),
        httpOnly: true,
        sameSite: "Lax",
        path: "/oauth",
        secure,
      });
    },
  };
}
