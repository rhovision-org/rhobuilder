// Legacy invitation-era registry loader. New accounts live in the SQLite account store
// (accounts.mjs); this module only reads the old users.json during one-time migration.
import { existsSync, readFileSync } from "node:fs";

export const USER_ID = /^[a-z_][a-z0-9_-]{0,31}$/;
export const LEGACY_SCHEMA = "rhobuilder.public-users/v1";

export function validateUserId(id) {
  if (typeof id !== "string" || !USER_ID.test(id)) {
    throw new Error(
      "account id must be a lowercase Unix-style id (letters, digits, _ or -, max 32)",
    );
  }
  return id;
}

export function loadRegistry(file) {
  if (!existsSync(file)) return { schema: LEGACY_SCHEMA, users: {}, epochs: {} };
  const parsed = JSON.parse(readFileSync(file, "utf8"));
  if (!parsed || parsed.schema !== LEGACY_SCHEMA || typeof parsed.users !== "object") {
    throw new Error(`legacy public registry ${file} has an unexpected schema`);
  }
  if (!parsed.epochs || typeof parsed.epochs !== "object") parsed.epochs = {};
  return parsed;
}
