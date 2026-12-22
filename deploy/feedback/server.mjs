// Feedback relay: checks an ALTCHA proof of work, then hands one plain-text email to a
// sendmail-compatible command. The recipient is fixed by the operator, never by a request.
// No npm dependencies, no storage, no cookies, no message content in the logs.
//
// How it connects (install steps are in README.md):
//   docs/src/feedback.html    <meta name="feedback-endpoint"> holds this relay's public address
//   nginx /feedback-api/      forwards that address to 127.0.0.1:3095, where this listens
//   FEEDBACK_SENDMAIL         command that delivers the mail; the systemd unit uses msmtp
//   feedback-msmtprc          SMTP host and login for msmtp, in /etc/rhobuilder on the server

import { spawn } from "node:child_process";
import {
  createHmac,
  pbkdf2 as pbkdf2Callback,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import http from "node:http";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const pbkdf2 = promisify(pbkdf2Callback);

const ALGORITHM = "PBKDF2/SHA-256";
const COST = 5000;
const KEY_LENGTH = 32;
const KEY_PREFIX = "00"; // about 256 derivations for the sender, one for this server
const CHALLENGE_TTL_MS = 20 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_BODY = 64 * 1024;
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

class Refusal extends Error {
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

function encodeHeader(text) {
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  // RFC 2047 words are at most 75 characters; split between code points, not bytes.
  const words = [];
  let chunk = "";
  for (const char of text) {
    if (Buffer.byteLength(chunk + char) > 42) {
      words.push(chunk);
      chunk = "";
    }
    chunk += char;
  }
  words.push(chunk);
  return words.map((word) => `=?UTF-8?B?${Buffer.from(word).toString("base64")}?=`).join("\n ");
}

export function readFeedback(fields) {
  const name = String(fields.get("name") ?? "")
    .replace(/[\p{Cc}\u2028\u2029]+/gu, " ")
    .trim();
  const email = String(fields.get("email") ?? "").trim();
  const message = String(fields.get("message") ?? "")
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

export function buildMail({ name, email, message }, { from, to }, now = new Date()) {
  const body = `Name: ${name}\nEmail: ${email}\n\n${message}\n`;
  return [
    `From: rhobuilder feedback <${from}>`,
    `To: ${to}`,
    `Reply-To: ${email}`,
    `Subject: ${encodeHeader(`rhobuilder feedback from ${name}`)}`,
    `Date: ${now.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${randomUUID()}@${from.split("@")[1]}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(body).toString("base64").replace(/.{76}/g, "$&\n"),
    "",
  ].join("\n");
}

export function sendWith(command) {
  return (mail, to) =>
    new Promise((resolve, reject) => {
      // An argument list, never a shell string; request data only travels over stdin.
      const child = spawn(command[0], [...command.slice(1), to], {
        stdio: ["pipe", "ignore", "inherit"],
        timeout: 25_000,
      });
      child.on("error", reject);
      child.on("close", (code) =>
        code === 0 ? resolve() : reject(new Error(`mail command exited with ${code}`)),
      );
      child.stdin.on("error", () => {});
      child.stdin.end(mail);
    });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
      else chunks.length = 0;
    });
    req.on("end", () => {
      if (size > MAX_BODY) reject(new Refusal(413, "That message is too long."));
      else resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", reject);
  });
}

export function createFeedbackServer({
  from,
  to,
  send,
  secret = randomBytes(32),
  perAddressPerHour = 5,
  perHour = 60,
  now = Date.now,
  log = console.error,
}) {
  const used = new Map(); // challenge signature -> expiry
  let accepted = []; // { address, at } for the last hour

  function prune() {
    const time = now();
    for (const [signature, expiresAt] of used) if (expiresAt <= time) used.delete(signature);
    accepted = accepted.filter((entry) => entry.at > time - HOUR_MS);
  }

  async function handleSend(req) {
    const fields = new URLSearchParams(await readBody(req));
    const feedback = readFeedback(fields);
    prune();
    const address = String(req.headers["x-real-ip"] || req.socket.remoteAddress || "");
    const mine = accepted.filter((entry) => entry.address === address).length;
    if (mine >= perAddressPerHour || accepted.length >= perHour) {
      throw new Refusal(429, "Too much feedback has been sent recently.");
    }
    const proof = await verifyPayload(fields.get("altcha"), secret, now());
    // Checked and marked with no await in between, so one proof sends one message.
    if (!proof || used.has(proof.signature)) {
      throw new Refusal(400, "The spam check expired or was not completed.");
    }
    used.set(proof.signature, proof.expiresAt);
    accepted.push({ address, at: now() });
    try {
      await send(buildMail(feedback, { from, to }), to);
    } catch (error) {
      log(`feedback: mail was not accepted: ${error.message}`);
      throw new Refusal(502, "Your feedback could not be delivered.");
    }
  }

  return http.createServer(async (req, res) => {
    const reply = (status, value) => {
      res.writeHead(status, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        // Local studios post from their own loopback origin. No credentials are used.
        "access-control-allow-origin": "*",
      });
      res.end(value === undefined ? undefined : JSON.stringify(value));
    };
    try {
      const route = `${req.method} ${String(req.url).split("?")[0]}`;
      if (route === "GET /healthz") reply(200, { ok: true, service: "rhobuilder-feedback" });
      else if (route === "GET /challenge") reply(200, createChallenge(secret, now()));
      else if (route === "POST /send") {
        await handleSend(req);
        reply(200, { ok: true });
      } else reply(404, { ok: false, error: "Not found." });
    } catch (error) {
      if (!(error instanceof Refusal)) log(`feedback: ${error.message}`);
      const refused = error instanceof Refusal;
      reply(refused ? error.status : 500, {
        ok: false,
        error: refused ? error.message : "Your feedback was not sent.",
      });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const to = process.env.FEEDBACK_TO || "rhobuilder@rhovision.org";
  const from = process.env.FEEDBACK_FROM || to;
  const command = (process.env.FEEDBACK_SENDMAIL || "/usr/sbin/sendmail -i").split(/\s+/);
  const port = Number(process.env.FEEDBACK_PORT || 3095);
  if (!EMAIL.test(to) || !EMAIL.test(from)) {
    console.error("feedback: FEEDBACK_TO and FEEDBACK_FROM must be plain email addresses");
    process.exit(2);
  }
  // Loopback only: X-Real-IP is trusted because nginx is the only public listener.
  createFeedbackServer({ from, to, send: sendWith(command) }).listen(port, "127.0.0.1", () =>
    console.error(`feedback: listening on 127.0.0.1:${port}, sending to ${to}`),
  );
}
