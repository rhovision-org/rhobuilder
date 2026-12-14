import assert from "node:assert/strict";
import test from "node:test";

import { createWalletSession } from "../wallet-session.mjs";

// @state:SM-WALLET-001
// @state:SM-WALLET-003
test("an operation lease snapshots the secret and releases its own copy", () => {
  const session = createWalletSession();
  assert.equal(session.acquire(), null);
  assert.equal(session.remember("first-password", "rev-first"), true);
  const first = session.acquire();
  assert.ok(first);
  assert.equal(first.password.toString(), "first-password");
  assert.equal(first.address, "rev-first");

  assert.equal(session.remember("second-password", "rev-second"), true);
  const second = session.acquire();
  assert.equal(first.password.toString(), "first-password");
  assert.equal(second.password.toString(), "second-password");
  assert.equal(second.address, "rev-second");

  first.release();
  assert.equal(first.password.every((byte) => byte === 0), true);
  assert.equal(second.password.toString(), "second-password");
  second.release();
  assert.equal(second.password.every((byte) => byte === 0), true);
  assert.equal(session.leaseCount(), 0);
});

// @state:SM-WALLET-001
test("lock refuses new leases, drains held ones, then forgets the secret", async () => {
  const session = createWalletSession();
  session.remember("drain-password", "rev-drain");
  const lease = session.acquire();
  let settled = false;
  const locking = session.lock().then((result) => {
    settled = true;
    return result;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(settled, false);
  assert.equal(session.acquire(), null, "lock blocks new operations immediately");
  assert.equal(session.snapshot().locked, true);
  lease.release();
  assert.deepEqual(await locking, { locked: true, inUse: 0 });
  assert.equal(session.snapshot().unlocked, false);
  assert.equal(session.snapshot().address, "");
  assert.equal(session.acquire(), null);
});

// @state:SM-WALLET-003
test("a lock that cannot drain reports the wallet still in use", async () => {
  const session = createWalletSession();
  session.remember("busy-password", "rev-busy");
  const lease = session.acquire();
  const result = await session.lock({ timeoutMs: 5 });
  assert.equal(result.locked, false);
  assert.equal(result.inUse, 1);
  assert.equal(session.snapshot().unlocked, true, "a failed lock must not claim zeroed");
  const retry = session.acquire();
  assert.ok(retry);
  retry.release();
  lease.release();
});

// @state:SM-WALLET-002
test("a completion from before a lock or newer unlock cannot restore stale state", async () => {
  const session = createWalletSession();
  session.remember("initial-password", "rev-initial");
  const beforeLock = session.version();
  await session.lock();
  assert.equal(
    session.remember("stale-password", "rev-stale", { ifVersion: beforeLock }),
    false,
  );
  assert.equal(session.snapshot().unlocked, false);
  const beforeSecondLock = session.version();
  await session.lock();
  assert.equal(
    session.remember("after-lock", "rev-after-lock", { ifVersion: beforeSecondLock }),
    false,
    "locking an already-locked wallet still invalidates pending completions",
  );

  const beforeUnlock = session.version();
  assert.equal(
    session.remember("winner-password", "rev-winner", { ifVersion: beforeUnlock }),
    true,
  );
  assert.equal(
    session.remember("loser-password", "rev-loser", { ifVersion: beforeUnlock }),
    false,
    "the first commit advances the epoch",
  );
  const lease = session.acquire();
  assert.equal(lease.password.toString(), "winner-password");
  assert.equal(lease.address, "rev-winner");
  lease.release();
});
