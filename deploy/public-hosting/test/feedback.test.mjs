// Feedback form API and the admin inbox over HTTP.
import assert from "node:assert/strict";
import { pbkdf2Sync } from "node:crypto";
import test from "node:test";

import { createAccountStore } from "../src/accounts.mjs";
import { createChallenge, createFeedback, readFeedback } from "../src/feedback.mjs";
import {
  ORIGIN,
  request,
  sessionCookieFor,
  startControlPlane,
  startFakeDsh,
  startMockIdp,
  tempUser,
} from "./support.mjs";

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

const FIELDS = { name: "Ada", email: "ada@example.com", message: "Hello" };

function inbox(t, options = {}) {
  const store = createAccountStore();
  t.after(() => store.close());
  const feedback = createFeedback({ store, ...options });
  const submit = (fields, address = "192.0.2.1") =>
    feedback.submit({ ...FIELDS, ...fields }, address);
  return { store, feedback, submit };
}

const refused = (status) => (error) => error.status === status;

// @state:SM-FEED-001
test("a solved challenge stores exactly one message", async (t) => {
  const { store, feedback, submit } = inbox(t);
  const altcha = solve(feedback.challenge());
  const results = await Promise.allSettled([submit({ altcha }), submit({ altcha })]);
  assert.deepEqual(results.map((result) => result.status).sort(), ["fulfilled", "rejected"]);
  assert.deepEqual(store.feedbackCounts(), { total: 1, unread: 1 });
});

test("missing, forged, unsolved and expired proofs are refused", async (t) => {
  let time = Date.now();
  const { store, feedback, submit } = inbox(t, { now: () => time });
  await assert.rejects(submit({}), refused(400));
  await assert.rejects(submit({ altcha: solve(createChallenge("another secret")) }), refused(400));

  const issued = feedback.challenge();
  const eased = structuredClone(issued);
  eased.parameters.keyPrefix = "";
  await assert.rejects(submit({ altcha: solve(eased) }), refused(400));

  const wrong = JSON.parse(Buffer.from(solve(issued), "base64"));
  wrong.solution.counter += 1;
  const altcha = Buffer.from(JSON.stringify(wrong)).toString("base64");
  await assert.rejects(submit({ altcha }), refused(400));

  const late = solve(issued);
  time += 21 * 60 * 1000;
  await assert.rejects(submit({ altcha: late }), refused(400));
  assert.equal(store.feedbackCounts().total, 0);
});

// @state:SM-FEED-001
test("feedback is limited per address, per hour and in total", async (t) => {
  let time = Date.now();
  const { store, feedback, submit } = inbox(t, {
    now: () => time,
    perAddressPerHour: 1,
    perHour: 2,
    maxStored: 3,
  });
  const send = (address) => submit({ altcha: solve(feedback.challenge()) }, address);
  await send("192.0.2.1");
  await assert.rejects(send("192.0.2.1"), refused(429));
  await assert.rejects(submit({ altcha: "bogus" }, "192.0.2.1"), refused(429));
  await send("192.0.2.2");
  await assert.rejects(send("192.0.2.3"), refused(429));
  time += 61 * 60 * 1000;
  await send("192.0.2.1");
  await assert.rejects(send("192.0.2.2"), refused(503));
  store.removeFeedback(store.listFeedback()[0].id);
  await send("192.0.2.2");
  assert.equal(store.feedbackCounts().total, 3);
});

test("form fields are checked and keep non-ASCII text", () => {
  const name = "Zoë 山田太郎 🙂";
  assert.equal(readFeedback({ ...FIELDS, name: `${name}\r\nBcc: x` }).name, `${name} Bcc: x`);
  assert.throws(() => readFeedback({ ...FIELDS, email: "e@example.com\nBcc: v@example.com" }));
  assert.throws(() => readFeedback({ ...FIELDS, message: " " }));
  assert.throws(() => readFeedback({ ...FIELDS, message: "x".repeat(5001) }));
});

async function environment(t) {
  const idp = await startMockIdp();
  const dsh = { owner: await startFakeDsh("owner"), bob: await startFakeDsh("bob") };
  const users = ["owner", "bob"].map((id) =>
    tempUser(id, dsh[id].port, { provider: "github", subject: `gh-${id}` }),
  );
  const control = await startControlPlane({
    users,
    dsh,
    idp,
    configOverrides: { adminEmails: ["owner@example.com"] },
  });
  t.after(async () => {
    await control.close();
    await Promise.all([dsh.owner.close(), dsh.bob.close()]);
    await idp.close();
  });
  const signIn = (id, options) =>
    sessionCookieFor(control, idp, users.find((user) => user.id === id), "github", options);
  const get = (path, cookie, headers = {}) =>
    request(control.port, path, { headers: { ...(cookie ? { cookie } : {}), ...headers } });
  const form = (path, fields, headers = {}) =>
    request(control.port, path, {
      method: "POST",
      rawBody: new URLSearchParams(fields).toString(),
      headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
    });
  const send = async (fields = {}) => {
    const issued = await get("/feedback-api/challenge");
    return form(
      "/feedback-api/send",
      { ...FIELDS, altcha: solve(issued.json), ...fields },
      { origin: "http://127.0.0.1:4173" },
    );
  };
  return { control, signIn, get, form, send };
}

// @access:T-HOST-15
test("anyone can send feedback but only an admin can read, mark or delete it", async (t) => {
  const { control, signIn, get, form, send } = await environment(t);
  const sent = await send({ message: "<script>alert(1)</script>\nsecond line" });
  assert.equal(sent.status, 200, sent.body);
  assert.equal(sent.headers["access-control-allow-origin"], "*");
  assert.equal((await send({ altcha: "" })).status, 400);
  assert.equal((await get("/feedback-api/send")).status, 404);
  assert.equal((await send({ message: "x".repeat(70_000) })).status, 413);

  assert.equal((await get("/rhobuilder/api/admin/feedback")).status, 401);
  const bob = await signIn("bob");
  assert.equal(bob.callback.headers.location, "/starting?next=%2F");
  assert.equal((await get("/rhobuilder/api/admin/feedback", bob.cookie)).status, 403);
  const asBob = { cookie: bob.cookie, origin: ORIGIN };
  assert.equal((await form("/rhobuilder/api/admin/feedback/remove", { id: "1" }, asBob)).status, 403);

  const owner = await signIn("owner");
  const page = await get("/admin", owner.cookie);
  assert.match(page.body, /1 new/);
  assert.match(page.body, /&lt;script&gt;alert\(1\)&lt;\/script&gt;\nsecond line/);
  assert.doesNotMatch(page.body, /<script/i);
  const list = await get("/rhobuilder/api/admin/feedback", owner.cookie);
  assert.equal(list.json.unread, 1);
  const id = String(list.json.feedback[0].id);

  const noOrigin = await form("/rhobuilder/api/admin/feedback/remove", { id }, { cookie: owner.cookie });
  assert.equal(noOrigin.status, 403);
  const asOwner = { cookie: owner.cookie, origin: ORIGIN };
  const read = await form("/rhobuilder/api/admin/feedback/read", { id }, asOwner);
  assert.equal(read.headers.location, "/admin");
  assert.deepEqual(control.accountStore.feedbackCounts(), { total: 1, unread: 0 });
  await form("/rhobuilder/api/admin/feedback/remove", { id }, asOwner);
  assert.deepEqual(control.accountStore.feedbackCounts(), { total: 0, unread: 0 });
  const again = await form("/rhobuilder/api/admin/feedback/remove", { id }, asOwner);
  assert.equal(again.headers.location, "/admin?error=feedback_not_found");
});

// @access:T-HOST-16
test("an admin is told about unread feedback at sign-in and nobody else is", async (t) => {
  const { control, signIn, get } = await environment(t);
  assert.equal((await signIn("owner")).callback.headers.location, "/starting?next=%2F");
  control.accountStore.addFeedback(FIELDS);
  control.accountStore.addFeedback(FIELDS);

  const bob = await signIn("bob");
  assert.equal(bob.callback.headers.location, "/starting?next=%2F");
  const refusedNotice = await get("/admin/new-feedback?next=%2F", bob.cookie);
  assert.equal(refusedNotice.headers.location, "/starting?next=%2F");
  assert.doesNotMatch(refusedNotice.body, /unread/);

  const owner = await signIn("owner", { next: "/design" });
  assert.equal(owner.callback.headers.location, "/admin/new-feedback?next=%2Fdesign");
  const notice = await get(owner.callback.headers.location, owner.cookie);
  assert.equal(notice.status, 200);
  assert.match(notice.body, /2 unread messages/);
  assert.match(notice.body, /href="\/admin#feedback"/);
  assert.match(notice.body, /href="\/starting\?next=%2Fdesign"/);
  const outside = await get("/admin/new-feedback?next=https%3A%2F%2Fevil.example", owner.cookie);
  assert.doesNotMatch(outside.body, /evil/);

  assert.equal(
    (await signIn("owner", { next: "/admin" })).callback.headers.location,
    "/starting?next=%2Fadmin",
  );
  for (const { id } of control.accountStore.listFeedback()) {
    control.accountStore.markFeedbackRead(id);
  }
  assert.equal((await signIn("owner")).callback.headers.location, "/starting?next=%2F");
});
