// In-memory wallet unlock capability for the DSH plugin host.
//
// The master secret is owned here. A command acquires a lease with a copy of the secret
// for that one CLI call; callers must not read a shared Buffer across awaits. Locking
// rejects new leases, drains held ones, then zeroes the master. Every mutation advances
// the epoch, so a command that started before a lock or another unlock cannot commit a
// stale unlock when it later finishes.

export function createWalletSession({ drainTimeoutMs = 25_000 } = {}) {
  let epoch = 0;
  let secret = null;
  let address = "";
  let configured = false;
  let locking = false;
  const leases = new Set();
  const drainWaiters = new Set();

  function wakeDrain() {
    for (const wake of drainWaiters) wake();
    drainWaiters.clear();
  }

  function version() {
    return epoch;
  }

  function snapshot() {
    const unlocked = secret !== null && !locking;
    return {
      epoch,
      locked: !unlocked,
      unlocked,
      address: unlocked ? address : "",
      configured,
    };
  }

  // @state:SM-WALLET-001
  // @state:SM-WALLET-003
  function acquire() {
    if (secret === null || locking) return null;
    const lease = {
      epoch,
      address,
      password: Buffer.from(secret),
      released: false,
      release() {
        if (this.released) return;
        this.released = true;
        this.password.fill(0);
        leases.delete(lease);
        if (leases.size === 0) wakeDrain();
      },
    };
    leases.add(lease);
    return lease;
  }

  // @state:SM-WALLET-002
  function remember(password, nextAddress, { ifVersion = null } = {}) {
    if (locking) return false;
    if (ifVersion !== null && ifVersion !== epoch) return false;
    if (secret) secret.fill(0);
    secret = Buffer.from(String(password), "utf8");
    address = typeof nextAddress === "string" ? nextAddress : "";
    configured = true;
    epoch += 1;
    return true;
  }

  function markConfigured(value = true) {
    if (value === true) configured = true;
  }

  async function lock({ timeoutMs = drainTimeoutMs } = {}) {
    epoch += 1;
    if (secret === null && leases.size === 0) {
      address = "";
      locking = false;
      return { locked: true, inUse: 0 };
    }
    locking = true;
    if (leases.size > 0) {
      await new Promise((resolve) => {
        let timer = null;
        const done = () => {
          if (timer) clearTimeout(timer);
          drainWaiters.delete(done);
          resolve();
        };
        drainWaiters.add(done);
        timer = setTimeout(done, Math.max(0, timeoutMs));
      });
    }
    if (leases.size > 0) {
      const inUse = leases.size;
      locking = false;
      return { locked: false, inUse, error: "wallet is busy with another operation" };
    }
    if (secret) secret.fill(0);
    secret = null;
    address = "";
    locking = false;
    return { locked: true, inUse: 0 };
  }

  return {
    version,
    snapshot,
    acquire,
    remember,
    markConfigured,
    lock,
    leaseCount() {
      return leases.size;
    },
  };
}
