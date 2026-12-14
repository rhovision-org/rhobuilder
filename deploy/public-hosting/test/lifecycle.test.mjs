import assert from "node:assert/strict";
import test from "node:test";

import {
  BusyError,
  StartError,
  createInstanceManager,
  validateLaunchUrl,
} from "../src/instances.mjs";
import { reduceInstance } from "../src/instance-state.mjs";

function deferred() {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function harness({
  maxActive = 2,
  startGates = new Map(),
  stopGates = new Map(),
  exchangeGates = new Map(),
  exchangeFailures = new Set(),
  onStop = null,
} = {}) {
  const calls = [];
  const active = new Set();
  const urls = new Map();
  let persistUrl = false;
  const controller = {
    async start(id) {
      calls.push(["start", id]);
      const gate = startGates.get(id);
      if (gate) await gate.promise;
      active.add(id);
    },
    async stop(id) {
      calls.push(["stop", id]);
      const gate = stopGates.get(id);
      if (gate) await gate.promise;
      active.delete(id);
      onStop?.(id);
    },
    async status(id) {
      return active.has(id) ? "active" : "inactive";
    },
    async url(id) {
      if (!active.has(id) && !persistUrl) return "";
      return urls.get(id) || "";
    },
  };
  let exchangeCount = 0;
  const manager = createInstanceManager({
    config: {
      authority: "studio.test",
      idleMinutes: 1,
      maxActive,
      startTimeoutMs: 2000,
      maxActiveEvict: true,
      pollMs: 1,
    },
    controller,
    exchange: async ({ port, launchUrl }) => {
      exchangeCount += 1;
      if (exchangeFailures.has(launchUrl)) {
        throw new StartError("the launch token was already consumed");
      }
      const id = [...urls.entries()].find(([, value]) => value === launchUrl)?.[0] || "";
      const gate = exchangeGates.get(id);
      if (gate) await gate.promise;
      return `dsh-auth-${port}=${launchUrl}`;
    },
    probe: async () => true,
    sleep: () => new Promise((resolve) => setTimeout(resolve, 1)),
  });
  return {
    manager,
    calls,
    active,
    urls,
    exchanges: () => exchangeCount,
    setUrl(id, url) {
      urls.set(id, url);
    },
    persist(value) {
      persistUrl = value;
    },
  };
}

function launch(id, port) {
  return `http://127.0.0.1:${port}/?token=${id}`;
}

// @state:SM-INST-002
test("a starting instance consumes capacity and concurrent admission does not exceed maxActive", async () => {
  const startGate = deferred();
  const env = harness({ maxActive: 1, startGates: new Map([["alice", startGate]]) });
  env.setUrl("alice", launch("alice", 32000));
  env.setUrl("bob", launch("bob", 32001));
  const alice = env.manager.acquire({ id: "alice", port: 32000 });
  await assert.rejects(env.manager.acquire({ id: "bob", port: 32001 }), BusyError);
  assert.equal(env.calls.filter(([action]) => action === "start").length, 1);
  startGate.resolve();
  const lease = await alice;
  assert.equal(lease.port, 32000);
  lease.release();
});

// @state:SM-INST-002
test("two concurrent admissions cannot evict the same idle instance", async () => {
  const stopGate = deferred();
  const env = harness({
    maxActive: 1,
    stopGates: new Map([["alice", stopGate]]),
  });
  env.setUrl("alice", launch("alice", 32000));
  env.setUrl("bob", launch("bob", 32001));
  env.setUrl("carol", launch("carol", 32002));
  const first = await env.manager.acquire({ id: "alice", port: 32000 });
  first.release();
  const bob = env.manager.acquire({ id: "bob", port: 32001 });
  await assert.rejects(
    env.manager.acquire({ id: "carol", port: 32002 }),
    BusyError,
    "the victim is already retiring and still occupies the slot",
  );
  stopGate.resolve();
  const lease = await bob;
  assert.equal(env.manager.state("alice"), null);
  lease.release();
});

// @state:SM-INST-002
test("a failed stop keeps its capacity slot until a later stop succeeds", async () => {
  const failed = { promise: Promise.reject(new Error("unit failed to stop")) };
  const stopGates = new Map([["alice", failed]]);
  const env = harness({ maxActive: 1, stopGates });
  env.setUrl("alice", launch("alice", 32000));
  const lease = await env.manager.acquire({ id: "alice", port: 32000 });
  lease.release();
  await assert.rejects(env.manager.stop("alice"));
  assert.equal(env.manager.state("alice")?.phase, "stopping");
  assert.equal(env.manager.activeCount(), 1);
  stopGates.delete("alice");
  await env.manager.stop("alice");
  assert.equal(env.manager.state("alice"), null);
});

// @state:SM-INST-004
// @state:SM-EVT-001
test("a stop during start prevents the old completion from publishing the instance", async () => {
  const startGate = deferred();
  const stopGate = deferred();
  const env = harness({
    startGates: new Map([["alice", startGate]]),
    stopGates: new Map([["alice", stopGate]]),
  });
  env.setUrl("alice", launch("alice", 32000));
  const acquiring = env.manager.acquire({ id: "alice", port: 32000 });
  await new Promise((resolve) => setImmediate(resolve));
  const stopping = env.manager.stop("alice");
  assert.equal(env.manager.state("alice").phase, "stopping");
  startGate.resolve();
  await new Promise((resolve) => setTimeout(resolve, 10));
  // The queued stop is still in flight; the stale start must not have published ready.
  assert.equal(env.manager.state("alice").phase, "stopping");
  assert.equal(env.manager.state("alice").cookie, "");
  stopGate.resolve();
  await stopping;
  const lease = await acquiring;
  assert.equal(lease.cookie, `dsh-auth-32000=${launch("alice", 32000)}`);
  assert.ok(lease.generation > 1, "the request started a fresh generation");
  lease.release();
  assert.deepEqual(
    env.calls.map(([action]) => action),
    ["start", "stop", "start"],
  );
});

// @state:SM-INST-003
test("a request arriving during a stop waits for it and then starts a fresh generation", async () => {
  const stopGate = deferred();
  const env = harness({ stopGates: new Map([["alice", stopGate]]) });
  env.setUrl("alice", launch("alice", 32000));
  const lease = await env.manager.acquire({ id: "alice", port: 32000 });
  lease.release();
  const oldGeneration = env.manager.state("alice").generation;
  const stopping = env.manager.stop("alice");
  const acquiring = env.manager.acquire({ id: "alice", port: 32000 });
  await new Promise((resolve) => setTimeout(resolve, 5));
  stopGate.resolve();
  await stopping;
  const next = await acquiring;
  assert.equal(env.manager.state("alice").generation, oldGeneration + 2);
  assert.ok(next.generation > oldGeneration);
  next.release();
  assert.deepEqual(
    env.calls.map(([action]) => action),
    ["start", "stop", "start"],
  );
});

// @state:SM-INST-006
test("reauth is shared per generation", async () => {
  const env = harness();
  env.setUrl("alice", launch("alice", 32000));
  const user = { id: "alice", port: 32000 };
  const lease = await env.manager.acquire(user);
  assert.equal(env.exchanges(), 1);
  const first = env.manager.reauth(user, lease);
  const second = env.manager.reauth(user, lease);
  const [cookieA, cookieB] = await Promise.all([first, second]);
  assert.equal(cookieA, cookieB);
  assert.equal(env.exchanges(), 2);
  lease.release();
});

// @state:SM-INST-006
// @state:SM-EVT-001
test("a reauth that finishes after a restart cannot overwrite the newer cookie", async () => {
  const gate = deferred();
  const exchangeGates = new Map();
  const env = harness({ exchangeGates });
  env.setUrl("alice", launch("alice", 32000));
  const user = { id: "alice", port: 32000 };
  const oldLease = await env.manager.acquire(user);
  exchangeGates.set("alice", gate);
  const stale = env.manager.reauth(user, oldLease);
  await new Promise((resolve) => setImmediate(resolve));
  await env.manager.stop("alice");
  oldLease.release();
  exchangeGates.delete("alice");
  const fresh = await env.manager.acquire(user);
  const freshCookie = env.manager.state("alice").cookie;
  gate.resolve();
  assert.equal(await stale, "");
  assert.equal(env.manager.state("alice").cookie, freshCookie);
  assert.ok(fresh.generation > oldLease.generation);
  fresh.release();
});

// @state:SM-RECOVER-001
test("a rotated launch token restarts the instance once and returns a fresh cookie", async () => {
  let env
  const oldUrl = launch("alice", 32000);
  const newUrl = "http://127.0.0.1:32000/?token=rotated";
  const failures = new Set();
  env = harness({
    onStop(id) {
      if (id === "alice") env.setUrl("alice", newUrl);
    },
    exchangeFailures: failures,
  });
  env.setUrl("alice", oldUrl);
  const user = { id: "alice", port: 32000 };
  const lease = await env.manager.acquire(user);
  assert.equal(env.manager.state("alice").launchUrl, oldUrl);
  failures.add(oldUrl);
  const cookie = await env.manager.reauth(user, lease);
  assert.match(cookie, /dsh-auth-32000=/);
  const record = env.manager.state("alice");
  assert.equal(record.launchUrl, newUrl);
  assert.ok(record.generation > lease.generation);
  assert.deepEqual(
    env.calls.map(([action]) => action),
    ["start", "stop", "start"],
  );
  lease.release();
});

// @state:SM-LAUNCH-001
// @state:SM-LAUNCH-003
test("a stale or wrong-port launch URL is never accepted", async () => {
  await assert.rejects(
    createInstanceManager({
      config: {
        authority: "studio.test",
        idleMinutes: 1,
        maxActive: 1,
        startTimeoutMs: 15,
        maxActiveEvict: true,
        pollMs: 1,
      },
      controller: {
        async start() {},
        async stop() {},
        async status() {
          return "inactive";
        },
        async url(id) {
          return id === "alice" ? launch("alice", 32000) : "";
        },
      },
      exchange: async () => "dsh-auth-stale=1",
      probe: async () => true,
      sleep: () => new Promise((resolve) => setTimeout(resolve, 1)),
    }).acquire({ id: "alice", port: 32000 }),
    StartError,
  );
  assert.equal(validateLaunchUrl("http://example.test:32000/?token=t", 32000), "");
  assert.equal(validateLaunchUrl("http://127.0.0.1:32001/?token=t", 32000), "");
  assert.equal(validateLaunchUrl("http://127.0.0.1:32000/", 32000), "");
  assert.equal(
    validateLaunchUrl("http://127.0.0.1:32000/?token=t", 32000),
    "http://127.0.0.1:32000/?token=t",
  );
  assert.equal(
    validateLaunchUrl("http://studio.test/?token=t", 32000, "studio.test"),
    "http://studio.test/?token=t",
    "a hosted launch URL advertises the configured public authority",
  );
  assert.equal(validateLaunchUrl("http://studio.test/?token=t", 32000, "other.test"), "");
  assert.equal(validateLaunchUrl("https://studio.test/?token=t", 32000, "studio.test"), "https://studio.test/?token=t");
});

// @state:SM-INST-001
test("the pure model only publishes a completion for the current generation", () => {
  const started = reduceInstance(null, {
    type: "start.requested",
    id: "alice",
    port: 32000,
    at: 1,
  });
  assert.equal(started.record.phase, "starting");
  assert.equal(started.effects[0].type, "start");
  const stopped = reduceInstance(started.record, {
    type: "stop.requested",
    id: "alice",
    at: 2,
  });
  assert.equal(stopped.record.phase, "stopping");
  assert.notEqual(stopped.record.generation, started.record.generation);
  const stale = reduceInstance(stopped.record, {
    type: "start.ready",
    generation: started.record.generation,
    cookie: "old",
    launchUrl: "old",
    at: 3,
  });
  assert.equal(stale.record.cookie, "");
  assert.equal(stale.record.phase, "stopping");
});
