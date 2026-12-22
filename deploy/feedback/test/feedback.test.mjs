import assert from "node:assert/strict";
import { pbkdf2Sync } from "node:crypto";
import test from "node:test";

import { buildMail, createChallenge, createFeedbackServer, readFeedback } from "../server.mjs";

function solve({ parameters, signature }) {
  const password = Buffer.alloc(20);
  Buffer.from(parameters.nonce, "hex").copy(password);
  const salt = Buffer.from(parameters.salt, "hex");
  for (let counter = 0; ; counter += 1) {
    password.writeUInt32BE(counter, 16);
    const key = pbkdf2Sync(password, salt, parameters.cost, parameters.keyLength, "sha256");
    const derivedKey = key.toString("hex");
    if (derivedKey.startsWith(parameters.keyPrefix)) {
      return Buffer.from(
        JSON.stringify({ challenge: { parameters, signature }, solution: { counter, derivedKey } }),
      ).toString("base64");
    }
  }
}

async function start(t, options = {}) {
  const mails = [];
  const server = createFeedbackServer({
    from: "form@example.org",
    to: "owner@example.org",
    send: async (mail, to) => mails.push({ mail, to }),
    log: () => {},
    ...options,
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const challenge = async () => (await fetch(`${base}/challenge`)).json();
  const post = (fields) =>
    fetch(`${base}/send`, {
      method: "POST",
      body: new URLSearchParams({
        name: "Ada",
        email: "ada@example.com",
        message: "Hello",
        ...fields,
      }),
    });
  return { mails, challenge, post };
}

test("a solved challenge sends exactly one email to the fixed recipient", async (t) => {
  const { mails, challenge, post } = await start(t);
  const altcha = solve(await challenge());
  const [first, second] = await Promise.all([post({ altcha }), post({ altcha })]);
  assert.deepEqual([first.status, second.status].sort(), [200, 400]);
  assert.equal(first.headers.get("access-control-allow-origin"), "*");
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, "owner@example.org");
  assert.match(mails[0].mail, /^Reply-To: ada@example\.com$/m);
});

test("missing, forged, unsolved and expired proofs are refused", async (t) => {
  let time = Date.now();
  const { mails, challenge, post } = await start(t, { now: () => time });
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ altcha: solve(createChallenge("another secret")) })).status, 400);

  const issued = await challenge();
  const eased = structuredClone(issued);
  eased.parameters.keyPrefix = "";
  assert.equal((await post({ altcha: solve(eased) })).status, 400);

  const wrong = JSON.parse(Buffer.from(solve(issued), "base64"));
  wrong.solution.counter += 1;
  const altcha = Buffer.from(JSON.stringify(wrong)).toString("base64");
  assert.equal((await post({ altcha })).status, 400);

  const late = solve(issued);
  time += 21 * 60 * 1000;
  assert.equal((await post({ altcha: late })).status, 400);
  assert.equal(mails.length, 0);
});

test("one address is limited per hour", async (t) => {
  const { mails, challenge, post } = await start(t, { perAddressPerHour: 1 });
  assert.equal((await post({ altcha: solve(await challenge()) })).status, 200);
  assert.equal((await post({ altcha: solve(await challenge()) })).status, 429);
  assert.equal(mails.length, 1);
});

test("a failed mail command is reported, not hidden", async (t) => {
  const { challenge, post } = await start(t, {
    send: async () => {
      throw new Error("refused");
    },
  });
  const response = await post({ altcha: solve(await challenge()) });
  assert.equal(response.status, 502);
  assert.equal((await response.json()).ok, false);
});

test("form fields cannot add mail headers", () => {
  const feedback = readFeedback(
    new URLSearchParams({
      name: "Eve\r\nBcc: victim@example.com",
      email: "eve@example.com",
      message: "line one\r\n.\r\nline two",
    }),
  );
  const [head] = buildMail(feedback, { from: "a@example.org", to: "b@example.org" }).split("\n\n");
  assert.doesNotMatch(head, /^Bcc:/m);
  assert.throws(() =>
    readFeedback(
      new URLSearchParams({ name: "E", email: "e@example.com\nBcc: v@example.com", message: "x" }),
    ),
  );
});

test("names and messages keep non-ASCII text", () => {
  const name = "Zoë Åström 山田太郎 — Обратная связь 🙂";
  const mail = buildMail(
    { name, email: "z@example.com", message: "Grüße 🙂" },
    { from: "a@example.org", to: "b@example.org" },
  );
  const [head, body] = mail.split("\n\n");
  const words = [...head.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)];
  assert.ok(words.every(([word]) => word.length <= 75));
  const subject = words.map(([, data]) => Buffer.from(data, "base64").toString()).join("");
  assert.equal(subject, `rhobuilder feedback from ${name}`);
  assert.match(Buffer.from(body, "base64").toString(), /Grüße 🙂/);
});
