// Signed browser session cookie and durable session store for the public control plane.
// Sessions live only in the control plane (SQLite when a database is supplied); DSH auth
// cookies stay server-side.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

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
  db = null,
}) {
  const sessions = new Map();
  const hashId = (id) => createHash("sha256").update(String(id)).digest("hex");

  if (db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id_hash TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        epoch INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        revoked_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id);
    `);
  }

  function prune() {
    const at = now();
    if (db) {
      db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(at);
      return;
    }
    for (const [id, session] of sessions) {
      if (session.expiresAt <= at) sessions.delete(id);
    }
  }

  function destroyById(id) {
    if (db) {
      return db.prepare("DELETE FROM sessions WHERE id_hash = ?").run(hashId(id)).changes > 0;
    }
    return sessions.delete(id);
  }

  function readFromCookies(cookies) {
    prune();
    const raw = cookies?.[SESSION_COOKIE];
    if (!raw) return null;
    const id = verifySigned(raw, secret);
    if (!id) return null;
    if (db) {
      const row = db.prepare("SELECT * FROM sessions WHERE id_hash = ?").get(hashId(id));
      if (!row || row.revoked_at || row.expires_at <= now()) return null;
      return {
        id,
        userId: row.account_id,
        epoch: row.epoch,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
      };
    }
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
      if (db) {
        db.prepare(
          "INSERT INTO sessions (id_hash, account_id, epoch, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)",
        ).run(hashId(id), userId, epoch, at, session.expiresAt);
        return { ...session };
      }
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
      return destroyById(id);
    },
    destroyRequest(req) {
      const session = readFromCookies(parseCookies(req?.headers?.cookie));
      if (!session) return false;
      return destroyById(session.id);
    },
    destroyForUser(userId) {
      if (db) {
        return (
          db.prepare("DELETE FROM sessions WHERE account_id = ?").run(userId).changes > 0
        );
      }
      let removed = false;
      for (const [id, session] of sessions) {
        if (session.userId === userId) {
          sessions.delete(id);
          removed = true;
        }
      }
      return removed;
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
      if (db) return Number(db.prepare("SELECT COUNT(*) AS n FROM sessions").get().n);
      return sessions.size;
    },
    // @state:SM-SESS-001
    countForUser(userId) {
      prune();
      if (db) {
        return Number(
          db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?").get(userId).n,
        );
      }
      let count = 0;
      for (const session of sessions.values()) {
        if (session.userId === userId) count += 1;
      }
      return count;
    },
    activeUserIds() {
      prune();
      if (db) {
        return new Set(
          db.prepare("SELECT DISTINCT account_id FROM sessions").all().map((row) => row.account_id),
        );
      }
      return new Set([...sessions.values()].map((session) => session.userId));
    },
    all() {
      prune();
      if (db) {
        return db
          .prepare(
            "SELECT id_hash, account_id, epoch, created_at, expires_at FROM sessions",
          )
          .all()
          .map((row) => ({
            id: row.id_hash,
            userId: row.account_id,
            epoch: row.epoch,
            createdAt: row.created_at,
            expiresAt: row.expires_at,
          }));
      }
      return [...sessions.values()].map((session) => ({ ...session }));
    },
    clear() {
      if (db) {
        db.exec("DELETE FROM sessions");
        return;
      }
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
