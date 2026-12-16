import assert from "node:assert/strict";
import test from "node:test";

import {
  BusyError,
  StartError,
  createInstanceManager,
  exchangeLaunchCookie,
} from "../src/instances.mjs";
import { startFakeDsh } from "./support.mjs";

function managerFor(overrides = {}) {
  let clock = 1000;
  const active = new Set();
  const calls = [];
  const launches = new Map();
  const controller = {
    calls,
    async start(id) {
      calls.push(["start", id]);
      active.add(id);
    },
    async stop(id) {
      calls.push(["stop", id]);
      active.delete(id);
    },
    async status(id) {
      return active.has(id) ? "active" : "inactive";
    },
    async url(id) {
      return active.has(id) ? launches.get(id) || "" : "";
    },
  };
  const config = {
    authority: "studio.test",
    idleMinutes: 1,
    maxActive: 2,
    startTimeoutMs: 200,
    maxActiveEvict: true,
    pollMs: 10,
    ...overrides,
  };
  const exchangeCalls = [];
  const manager = createInstanceManager({
    config,
    controller,
    exchange: async ({ port, launchUrl }) => {
      exchangeCalls.push({ port, launchUrl });
      return `dsh-auth-x=${launchUrl}`;
    },
    probe: async () => true,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
  });
  return {
    manager,
    controller,
    calls,
    launches,
    exchangeCalls,
    setLaunch(id, url) {
      launches.set(id, url);
    },
    advance(ms) {
      clock += ms;
    },
    now: () => clock,
  };
}

test("instances start on demand, exchange the launch cookie once and share a start", async () => {
  const env = managerFor();
  env.setLaunch("alice", "http://127.0.0.1:32000/?token=a");
  const user = { id: "alice", port: 32000 };
  const [first, second] = await Promise.all([env.manager.acquire(user), env.manager.acquire(user)]);
  assert.equal(first.port, 32000);
  assert.equal(first.cookie, "dsh-auth-x=http://127.0.0.1:32000/?token=a");
  assert.equal(second.cookie, first.cookie);
  assert.equal(env.calls.filter(([action]) => action === "start").length, 1);
  assert.equal(env.exchangeCalls.length, 1);
  assert.equal(env.manager.activeCount(), 1);
  assert.equal(env.manager.state("alice").leases, 2);
  first.release();
  second.release();
  assert.equal(env.manager.state("alice").activeConnections, 0);
});

// @access:T-HOST-5
// @state:SM-INST-005
test("an idle instance is stopped; an open WebSocket keeps it alive", async () => {
  const env = managerFor();
  env.setLaunch("alice", "http://127.0.0.1:32000/?token=a");
  const user = { id: "alice", port: 32000 };
  const lease = await env.manager.acquire(user);
  env.advance(120_000);
  await env.manager.sweep();
  assert.ok(env.manager.state("alice"), "an open connection must keep the instance warm");
  lease.release();
  env.advance(120_000);
  await env.manager.sweep();
  assert.equal(env.manager.state("alice"), null);
  assert.ok(env.calls.some(([action, id]) => action === "stop" && id === "alice"));
});

test("max active evicts the oldest idle instance and refuses when all are busy", async () => {
  const env = managerFor({ maxActive: 1 });
  env.setLaunch("alice", "http://127.0.0.1:32000/?token=a");
  env.setLaunch("bob", "http://127.0.0.1:32001/?token=b");
  const alice = { id: "alice", port: 32000 };
  const bob = { id: "bob", port: 32001 };
  const first = await env.manager.acquire(alice);
  first.release();
  const bobLease = await env.manager.acquire(bob);
  assert.equal(env.manager.state("alice"), null);
  assert.ok(env.manager.state("bob"));

  env.setLaunch("alice", "http://127.0.0.1:32000/?token=a");
  await assert.rejects(env.manager.acquire(alice), BusyError);
  bobLease.release();
});

test("prepare starts without a lease, deduplicates polls and reports busy status", async () => {
  const env = managerFor({ maxActive: 1, maxActiveEvict: false });
  env.setLaunch("alice", "http://127.0.0.1:32000/?token=a");
  env.setLaunch("bob", "http://127.0.0.1:32001/?token=b");
  const alice = { id: "alice", port: 32000 };
  const bob = { id: "bob", port: 32001 };

  await Promise.all([env.manager.prepare(alice), env.manager.prepare(alice)]);
  assert.equal(env.calls.filter(([action]) => action === "start").length, 1);
  assert.equal(env.manager.state("alice").leases, 0);
  assert.equal(env.manager.status(alice).phase, "ready");

  // With no lease, an idle sweep can still retire a prepared instance.
  env.advance(120_000);
  await env.manager.sweep();
  assert.equal(env.manager.state("alice"), null);

  env.setLaunch("alice", "http://127.0.0.1:32000/?token=a");
  await env.manager.prepare(alice);
  await env.manager.prepare(bob);
  assert.equal(env.calls.filter(([action]) => action === "start").length, 2);
  const busy = env.manager.status(bob);
  assert.equal(busy.phase, "error");
  assert.equal(busy.retryable, true);
  assert.match(busy.hint, /busy/i);
  assert.equal(env.manager.status(alice).phase, "ready");
});

// @access:T-HOST-6
// @state:SM-EVT-002
test("an instance that never publishes a launch URL fails closed and is stopped", async () => {
  const env = managerFor({ startTimeoutMs: 30 });
  await assert.rejects(
    env.manager.ensure({ id: "alice", port: 32000 }),
    StartError,
  );
  assert.ok(env.calls.some(([action, id]) => action === "stop" && id === "alice"));
  assert.equal(env.manager.state("alice"), null);
});

test("reauth exchanges the launch token again for the existing instance", async () => {
  const env = managerFor();
  env.setLaunch("alice", "http://127.0.0.1:32000/?token=a");
  const user = { id: "alice", port: 32000 };
  await env.manager.ensure(user);
  await env.manager.reauth(user);
  assert.equal(env.exchangeCalls.length, 2);
  assert.equal(env.calls.filter(([action]) => action === "start").length, 1);
});

test("launch cookie exchange requires the token and a dsh-auth Set-Cookie", async () => {
  const dsh = await startFakeDsh("exchange");
  try {
    const cookie = await exchangeLaunchCookie({
      port: dsh.port,
      launchUrl: dsh.launchUrl,
      authority: "studio.test",
    });
    assert.match(cookie, /^dsh-auth-[A-Za-z0-9_-]+=secret-exchange$/);
    assert.equal(dsh.state.tokenExchanges, 1);
    await assert.rejects(
      exchangeLaunchCookie({
        port: dsh.port,
        launchUrl: "http://127.0.0.1:1/?token=wrong",
        authority: "studio.test",
      }),
      StartError,
    );
  } finally {
    await dsh.close();
  }
});
