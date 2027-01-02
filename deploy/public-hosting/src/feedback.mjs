// Feedback form API: checks an ALTCHA proof of work, then stores one message in the account
// database for the server owner to read at /admin. Anyone can post, signed in or not, so
// every message is bounded, rate-limited and capped in number, and is never logged.
//
//   docs/src/feedback.html    <meta name="feedback-endpoint"> holds this API's public address
//   GET  /feedback-api/challenge
//   POST /feedback-api/send

import {
  createHmac,
  pbkdf2 as pbkdf2Callback,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

const pbkdf2 = promisify(pbkdf2Callback);

const ALGORITHM = "PBKDF2/SHA-256";
const COST = 5000;
const KEY_LENGTH = 32;
const KEY_PREFIX = "00"; // about 256 derivations for the sender, one for this server
const CHALLENGE_TTL_MS = 20 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

export const FEEDBACK_BODY_LIMIT = 64 * 1024;

export class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ALTCHA signs the JSON of the challenge parameters with sorted keys.
function sign(parameters, secret) {
  const sorted = Object.fromEntries(
    Object.keys(parameters)
      .sort()
      .map((key) => [key, parameters[key]]),
  );
  return createHmac("sha256", secret).update(JSON.stringify(sorted)).digest("hex");
}

function sameHex(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createChallenge(secret, now = Date.now()) {
  const parameters = {
    algorithm: ALGORITHM,
    cost: COST,
    expiresAt: Math.floor((now + CHALLENGE_TTL_MS) / 1000),
    keyLength: KEY_LENGTH,
    keyPrefix: KEY_PREFIX,
    nonce: randomBytes(16).toString("hex"),
    salt: randomBytes(16).toString("hex"),
  };
  return { parameters, signature: sign(parameters, secret) };
}

// Returns the verified challenge's signature and expiry, or null.
export async function verifyPayload(payload, secret, now = Date.now()) {
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(String(payload), "base64").toString("utf8"));
  } catch {
    return null;
  }
  const parameters = parsed?.challenge?.parameters;
  const signature = parsed?.challenge?.signature;
  const { counter, derivedKey } = parsed?.solution ?? {};
  if (!parameters || typeof parameters !== "object") return null;
  if (!sameHex(signature, sign(parameters, secret))) return null;
  // The signature matched, so every parameter below is one this process issued.
  if (parameters.expiresAt * 1000 <= now) return null;
  if (!Number.isInteger(counter) || counter < 0 || counter > 0xffffffff) return null;
  const password = Buffer.alloc(20);
  Buffer.from(parameters.nonce, "hex").copy(password);
  password.writeUInt32BE(counter, 16);
  const key = await pbkdf2(
    password,
    Buffer.from(parameters.salt, "hex"),
    parameters.cost,
    parameters.keyLength,
    "sha256",
  );
  const hex = key.toString("hex");
  if (!hex.startsWith(parameters.keyPrefix) || !sameHex(hex, derivedKey)) return null;
  return { signature, expiresAt: parameters.expiresAt * 1000 };
}

export function readFeedback(fields) {
  const name = String(fields.name ?? "")
    .replace(/[\p{Cc}\u2028\u2029]+/gu, " ")
    .trim();
  const email = String(fields.email ?? "").trim();
  const message = String(fields.message ?? "")
    .replace(/\r\n?/g, "\n")
    .trim();
  if (!name || name.length > 100) throw new Refusal(400, "Please enter your name.");
  if (email.length > 254 || !EMAIL.test(email)) {
    throw new Refusal(400, "Please enter a valid email address.");
  }
  if (!message) throw new Refusal(400, "Please enter a message.");
  if (message.length > 5000) {
    throw new Refusal(400, "Please keep your message under 5,000 characters.");
  }
  return { name, email, message };
}

// @state:SM-FEED-001
export function createFeedback({
  store,
  now = Date.now,
  secret = randomBytes(32),
  perAddressPerHour = 5,
  perHour = 60,
  maxStored = 2000,
}) {
  const used = new Map(); // challenge signature -> expiry
  let accepted = []; // { address, at } for the last hour

  function prune() {
    const time = now();
    for (const [signature, expiresAt] of used) if (expiresAt <= time) used.delete(signature);
    accepted = accepted.filter((entry) => entry.at > time - HOUR_MS);
  }

  function checkLimits(address) {
    const mine = accepted.filter((entry) => entry.address === address).length;
    if (mine >= perAddressPerHour || accepted.length >= perHour) {
      throw new Refusal(429, "Too much feedback has been sent recently.");
    }
    if (store.feedbackCounts().total >= maxStored) {
      throw new Refusal(503, "The feedback inbox is full.");
    }
  }

  return {
    challenge: () => createChallenge(secret, now()),
    async submit(fields, address) {
      const feedback = readFeedback(fields);
      prune();
      // Refuse over-limit senders before the expensive proof derivation.
      checkLimits(address);
      const proof = await verifyPayload(fields.altcha, secret, now());
      // No await below, so one proof stores one message and the limits cannot be raced.
      prune();
      if (!proof || used.has(proof.signature)) {
        throw new Refusal(400, "The spam check expired or was not completed.");
      }
      checkLimits(address);
      store.addFeedback(feedback);
      used.set(proof.signature, proof.expiresAt);
      accepted.push({ address, at: now() });
    },
  };
}
