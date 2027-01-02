// Persistent account store for public hosting. Accounts are created automatically from
// verified OAuth identities; sessions and moderation state live in the same SQLite database.
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const ACCOUNT_ID = /^[a-z_][a-z0-9_-]{0,31}$/;
export const ACCOUNT_STATUS = new Set(["active", "disabled"]);

export function validateAccountId(id) {
  if (typeof id !== "string" || !ACCOUNT_ID.test(id)) {
    throw new Error(
      "account id must be a lowercase Unix-style id (letters, digits, _ or -, max 32)",
    );
  }
  return id;
}

function validatePort(port) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("account port is invalid");
  }
  return port;
}

function validateProvider(provider) {
  if (provider !== "github" && provider !== "google") {
    throw new Error("account provider must be github or google");
  }
  return provider;
}

function validateIdentityEmail(email) {
  const value = String(email || "").trim().toLowerCase();
  if (!value || !value.includes("@")) throw new Error("account email is required");
  return value;
}

function rowToAccount(row) {
  if (!row) return null;
  return {
    id: row.id,
    provider: row.provider,
    subject: row.subject ?? null,
    email: row.email,
    displayName: row.display_name || "",
    status: row.status,
    enabled: row.status === "active",
    epoch: row.epoch,
    port: row.port,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at ?? null,
  };
}

// @state:SM-STORE-001
// @state:SM-IDENT-001
export function createAccountStore({ file = ":memory:", now = () => Date.now() } = {}) {
  if (file !== ":memory:") {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(file);
  if (file !== ":memory:") chmodSync(file, 0o600);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      subject TEXT,
      email TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
      epoch INTEGER NOT NULL DEFAULT 1,
      port INTEGER NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      last_login_at INTEGER
    );
    CREATE UNIQUE INDEX IF NOT EXISTS accounts_provider_subject
      ON accounts(provider, subject) WHERE subject IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS accounts_provider_email
      ON accounts(provider, lower(email));
    CREATE TABLE IF NOT EXISTS sessions (
      id_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      epoch INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id);
    CREATE TABLE IF NOT EXISTS account_epochs (
      id TEXT PRIMARY KEY,
      epoch INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      read_at INTEGER
    );
  `);

  const byId = db.prepare("SELECT * FROM accounts WHERE id = ?");
  const bySubject = db.prepare(
    "SELECT * FROM accounts WHERE provider = ? AND subject = ? LIMIT 1",
  );
  const byEmail = db.prepare(
    "SELECT * FROM accounts WHERE provider = ? AND lower(email) = lower(?) ORDER BY created_at LIMIT 1",
  );
  const listAll = db.prepare("SELECT * FROM accounts ORDER BY created_at, id");
  const ports = db.prepare("SELECT port FROM accounts");
  const storedEpoch = db.prepare("SELECT epoch FROM account_epochs WHERE id = ?");
  const saveEpoch = db.prepare(`
    INSERT INTO account_epochs (id, epoch) VALUES (?, ?)
    ON CONFLICT(id) DO UPDATE SET epoch = excluded.epoch
  `);
  const insertAccount = db.prepare(`
    INSERT INTO accounts
      (id, provider, subject, email, display_name, status, epoch, port, created_at, last_login_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const selectSetting = db.prepare("SELECT value FROM settings WHERE key = ?");
  const saveSetting = db.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  const deleteSettingRow = db.prepare("DELETE FROM settings WHERE key = ?");
  const insertFeedback = db.prepare(
    "INSERT INTO feedback (name, email, message, created_at) VALUES (?, ?, ?, ?)",
  );
  const countFeedback = db.prepare(
    "SELECT COUNT(*) AS total, COUNT(*) - COUNT(read_at) AS unread FROM feedback",
  );
  const selectFeedback = db.prepare(
    "SELECT * FROM feedback ORDER BY read_at IS NOT NULL, id DESC LIMIT ?",
  );
  const markFeedback = db.prepare(
    "UPDATE feedback SET read_at = COALESCE(read_at, ?) WHERE id = ?",
  );
  const deleteFeedback = db.prepare("DELETE FROM feedback WHERE id = ?");

  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function allocatePort(portRange) {
    const [start, end] = portRange;
    const used = new Set([...ports.all()].map((row) => row.port));
    for (let port = start; port <= end; port += 1) {
      if (!used.has(port)) return port;
    }
    return null;
  }

  function newAccountId() {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const id = `u-${randomBytes(12).toString("hex")}`;
      if (!byId.get(id)) return id;
    }
    throw new Error("could not allocate an account id");
  }

  function touchLogin(id, identity, at) {
    const email = validateIdentityEmail(identity.email);
    const displayName = String(identity.displayName || identity.login || email).slice(0, 128);
    const conflict = byEmail.get(identity.provider, email);
    if (!conflict || conflict.id === id) {
      db.prepare(
        "UPDATE accounts SET email = ?, display_name = ?, last_login_at = ? WHERE id = ?",
      ).run(email, displayName, at, id);
    } else {
      db.prepare(
        "UPDATE accounts SET display_name = ?, last_login_at = ? WHERE id = ?",
      ).run(displayName, at, id);
    }
    return rowToAccount(byId.get(id));
  }

  return {
    file,
    db,
    get(id) {
      return rowToAccount(byId.get(id));
    },
    getBySubject(provider, subject) {
      if (!subject) return null;
      return rowToAccount(bySubject.get(provider, String(subject)));
    },
    getByEmail(provider, email) {
      return rowToAccount(byEmail.get(provider, String(email || "").trim()));
    },
    list() {
      return listAll.all().map(rowToAccount);
    },
    /**
     * Resolve a verified OAuth identity to an active account, creating a new account and
     * allocating a port on first sign-in. Synchronous so the unique constraints and port
     * allocation commit before the callback yields.
     */
    admit(identity, { portRange }) {
      const provider = validateProvider(identity?.provider);
      const subject = String(identity?.subject || "").trim();
      if (!subject) return { account: null, reason: "oauth" };
      const email = validateIdentityEmail(identity?.email);
      const at = now();
      return transaction(() => {
        const existingBySubject = subject ? bySubject.get(provider, subject) : null;
        if (existingBySubject) {
          if (existingBySubject.status !== "active") {
            return { account: null, reason: "account_disabled" };
          }
          return {
            account: touchLogin(existingBySubject.id, { ...identity, email }, at),
            created: false,
          };
        }
        const existingByEmail = byEmail.get(provider, email);
        if (existingByEmail) {
          if (existingByEmail.status !== "active") {
            return { account: null, reason: "account_disabled" };
          }
          if (existingByEmail.subject && String(existingByEmail.subject) !== subject) {
            return { account: null, reason: "identity_conflict" };
          }
          // Legacy pre-bound accounts receive the subject on first verified login.
          db.prepare(
            "UPDATE accounts SET subject = ?, email = ?, display_name = ?, last_login_at = ? WHERE id = ?",
          ).run(
            subject,
            email,
            String(identity.displayName || identity.login || email).slice(0, 128),
            at,
            existingByEmail.id,
          );
          return { account: rowToAccount(byId.get(existingByEmail.id)), created: false };
        }
        const port = allocatePort(portRange);
        if (!port) return { account: null, reason: "capacity" };
        const id = newAccountId();
        const epoch = (storedEpoch.get(id)?.epoch ?? 0) + 1;
        saveEpoch.run(id, epoch);
        insertAccount.run(
          id,
          provider,
          subject,
          email,
          String(identity.displayName || identity.login || email).slice(0, 128),
          "active",
          epoch,
          port,
          at,
          at,
        );
        return { account: rowToAccount(byId.get(id)), created: true };
      });
    },
    setStatus(id, status) {
      if (!ACCOUNT_STATUS.has(status)) throw new Error(`invalid account status ${status}`);
      const current = byId.get(id);
      if (!current) throw new Error(`account ${id} does not exist`);
      return transaction(() => {
        const epoch = Math.max(current.epoch, storedEpoch.get(id)?.epoch ?? 0) + 1;
        db.prepare("UPDATE accounts SET status = ?, epoch = ? WHERE id = ?").run(
          status,
          epoch,
          id,
        );
        saveEpoch.run(id, epoch);
        return rowToAccount(byId.get(id));
      });
    },
    remove(id) {
      return db.prepare("DELETE FROM accounts WHERE id = ?").run(id).changes > 0;
    },
    // @state:SM-SET-001
    getSetting(key) {
      const row = selectSetting.get(String(key));
      return row ? row.value : null;
    },
    // @state:SM-SET-001
    setSetting(key, value) {
      saveSetting.run(String(key), String(value), now());
    },
    // @state:SM-SET-001
    deleteSetting(key) {
      return deleteSettingRow.run(String(key)).changes > 0;
    },
    // @state:SM-FEED-001
    addFeedback({ name, email, message }) {
      return Number(insertFeedback.run(name, email, message, now()).lastInsertRowid);
    },
    feedbackCounts() {
      const { total, unread } = countFeedback.get();
      return { total, unread };
    },
    /** Unread messages first, newest first within each group. */
    listFeedback(limit = 100) {
      return selectFeedback.all(limit).map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        message: row.message,
        createdAt: row.created_at,
        readAt: row.read_at ?? null,
      }));
    },
    markFeedbackRead(id) {
      return markFeedback.run(now(), id).changes > 0;
    },
    removeFeedback(id) {
      return deleteFeedback.run(id).changes > 0;
    },
    /** Import a legacy registry record without reallocating its id or port. */
    importLegacy(record) {
      validateAccountId(record.id);
      validateProvider(record.provider);
      validatePort(Number(record.port));
      const email = validateIdentityEmail(record.email);
      const at = now();
      const existing = byId.get(record.id);
      if (existing) return { account: rowToAccount(existing), imported: false };
      const subject = record.subject ? String(record.subject) : null;
      if (subject && bySubject.get(record.provider, subject)) {
        throw new Error(`legacy account subject conflict for ${record.id}`);
      }
      const emailRow = byEmail.get(record.provider, email);
      if (emailRow && emailRow.id !== record.id) {
        throw new Error(`legacy account email conflict for ${record.id}`);
      }
      const previous = storedEpoch.get(record.id)?.epoch ?? 0;
      const epoch = Math.max(
        previous + 1,
        Number.isInteger(record.epoch) && record.epoch > 0 ? record.epoch : 1,
      );
      saveEpoch.run(record.id, epoch);
      insertAccount.run(
        record.id,
        record.provider,
        subject,
        email,
        String(record.displayName || record.display_name || email).slice(0, 128),
        record.enabled === false || record.status === "disabled" ? "disabled" : "active",
        epoch,
        Number(record.port),
        Number.isInteger(record.createdAt) ? record.createdAt : at,
        Number.isInteger(record.lastLoginAt) ? record.lastLoginAt : null,
      );
      return { account: rowToAccount(byId.get(record.id)), imported: true };
    },
    close() {
      db.close();
    },
  };
}
