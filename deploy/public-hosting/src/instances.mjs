// Per-user DSH instance lifecycle. The control plane starts an isolated instance, reads its
// launch URL, exchanges the one-time token for a DSH auth cookie server-side, and proxies
// with that cookie injected. The browser never sees either credential.
//
// Lifecycle state lives in `records` as pure datums (see instance-state.mjs). Physical
// controller calls are serialized per user, every command advances the generation, and a
// completion may only publish if its generation is still current.
import { execFile } from "node:child_process";
import http from "node:http";
import { promisify } from "node:util";

import { reduceInstance, isCurrent } from "./instance-state.mjs";
import { validateUserId } from "./registry.mjs";

const execFileAsync = promisify(execFile);
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export class BusyError extends Error {
  constructor(message = "all studio slots are busy; try again shortly") {
    super(message);
    this.name = "BusyError";
    this.code = "busy";
  }
}

export class StartError extends Error {
  constructor(message) {
    super(message);
    this.name = "StartError";
    this.code = "start";
  }
}

const STARTING_HINT = "Your private studio is starting. First launch can take a few seconds.";
const READY_HINT = "Your studio is ready.";
const BUSY_HINT = "All studio slots are busy right now. Try again shortly.";
const START_ERROR_HINT = "Your studio did not start. Try again.";

export function helperController({ command, timeoutMs = 20_000 }) {
  const argv = Array.isArray(command) ? command : [command];
  if (argv.length === 0 || typeof argv[0] !== "string") {
    throw new Error("instance helper command is missing");
  }
  const run = async (action, id) => {
    validateUserId(id);
    if (!["start", "stop", "status", "url"].includes(action)) {
      throw new Error(`instance helper: unknown action ${action}`);
    }
    return execFileAsync(argv[0], [...argv.slice(1), action, id], {
      timeout: timeoutMs,
      maxBuffer: 64 * 1024,
      env: { PATH: "/usr/bin:/bin" },
    });
  };
  return {
    async start(id) {
      await run("start", id);
    },
    async stop(id) {
      await run("stop", id);
    },
    async status(id) {
      try {
        const result = await run("status", id);
        return result.stdout.trim() === "active" ? "active" : "inactive";
      } catch {
        return "inactive";
      }
    },
    async url(id) {
      try {
        return (await run("url", id)).stdout.trim();
      } catch {
        return "";
      }
    },
  };
}

// @state:SM-LAUNCH-003
export function validateLaunchUrl(launchUrl, port, authority = "") {
  let url;
  try {
    url = new URL(launchUrl);
  } catch {
    return "";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "";
  const launchesOnPublicAuthority =
    Boolean(authority) && url.host.toLowerCase() === String(authority).toLowerCase();
  const launchesOnAllocatedLoopback =
    LOOPBACK.has(url.hostname.toLowerCase()) &&
    Number.isInteger(port) &&
    Number(url.port) === port;
  if (!launchesOnPublicAuthority && !launchesOnAllocatedLoopback) return "";
  const token = url.searchParams.get("token") || "";
  if (!token) return "";
  return launchUrl;
}

export function exchangeLaunchCookie({
  port,
  launchUrl,
  authority,
  timeoutMs = 5000,
}) {
  return new Promise((resolve, reject) => {
    let token;
    try {
      token = new URL(launchUrl).searchParams.get("token") || "";
    } catch {
      reject(new StartError("the instance launch URL is invalid"));
      return;
    }
    if (!token) {
      reject(new StartError("the instance launch URL has no token"));
      return;
    }
    const request = http.request(
      {
        host: "127.0.0.1",
        port,
        path: `/?token=${encodeURIComponent(token)}`,
        method: "GET",
        headers: { host: authority, accept: "text/html" },
        timeout: timeoutMs,
      },
      (response) => {
        response.resume();
        const cookies = response.headers["set-cookie"] || [];
        const pair = cookies
          .map((value) => String(value).split(";")[0].trim())
          .find((value) => value.startsWith("dsh-auth-"));
        if (!pair) {
          reject(new StartError("the instance did not issue a DSH auth cookie"));
          return;
        }
        resolve(pair);
      },
    );
    request.on("timeout", () => request.destroy(new Error("timed out")));
    request.on("error", (error) =>
      reject(new StartError(`launch token exchange failed: ${error.message}`)),
    );
    request.end();
  });
}

export function probeInstance({ port, authority, timeoutMs = 1000 }) {
  return new Promise((resolve) => {
    const request = http.request(
      {
        host: "127.0.0.1",
        port,
        path: "/",
        method: "GET",
        headers: { host: authority, accept: "text/html" },
        timeout: timeoutMs,
      },
      (response) => {
        response.resume();
        resolve(true);
      },
    );
    request.on("timeout", () => {
      request.destroy();
      resolve(false);
    });
    request.on("error", () => resolve(false));
    request.end();
  });
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function createInstanceManager({
  config,
  controller,
  exchange = exchangeLaunchCookie,
  probe = probeInstance,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const idleMs = config.idleMinutes * 60 * 1000;
  const pollMs = config.pollMs ?? 100;
  const records = new Map();
  const generations = new Map();
  const chains = new Map();
  const attempts = new Map();
  const reauths = new Map();
  const stops = new Map();
  const changeWaiters = new Map();
  // Failure outcomes outlive the lifecycle record (a failed start is cleaned up through
  // stopping -> absent) and are only cleared by an explicit retry or sign-out.
  const failures = new Map();
  // One-shot background preparations keyed by account; cancelled by sign-out.
  const prepares = new Map();
  const stopTokens = new Map();

  function notify(id) {
    const waiters = changeWaiters.get(id);
    if (!waiters) return;
    changeWaiters.delete(id);
    for (const wake of waiters) wake();
  }

  function waitForChange(id) {
    return new Promise((resolve) => {
      const waiters = changeWaiters.get(id) || new Set();
      waiters.add(resolve);
      changeWaiters.set(id, waiters);
    });
  }

  function nextGeneration(id) {
    const current = records.get(id)?.generation ?? 0;
    const previous = generations.get(id) ?? 0;
    const generation = Math.max(current, previous) + 1;
    generations.set(id, generation);
    return generation;
  }

  function apply(id, event) {
    const before = records.get(id) || null;
    const input =
      event.type === "start.requested" || event.type === "stop.requested"
        ? { ...event, generation: event.generation ?? nextGeneration(id) }
        : event;
    const result = reduceInstance(before, input);
    if (result.record === null) records.delete(id);
    else {
      records.set(id, result.record);
      generations.set(id, Math.max(generations.get(id) ?? 0, result.record.generation));
    }
    if (result.record !== before) notify(id);
    return result;
  }

  // Serialize physical controller work per user. A stop command can advance the logical
  // generation immediately while its controller call waits behind an in-flight start.
  function enqueue(id, task) {
    const previous = chains.get(id) || Promise.resolve();
    const next = previous.catch(() => {}).then(task);
    const settled = next.catch(() => {}).finally(() => {
      if (chains.get(id) === settled) chains.delete(id);
    });
    chains.set(id, settled);
    return next;
  }

  function makeLease(record) {
    let released = false;
    return {
      id: record.id,
      port: record.port,
      generation: record.generation,
      get cookie() {
        const current = records.get(record.id);
        return isCurrent(current, record.generation, "ready") ? current.cookie : "";
      },
      release() {
        if (released) return;
        released = true;
        apply(record.id, {
          type: "lease.released",
          generation: record.generation,
          at: now(),
        });
      },
    };
  }

  function recordFailure(id, epoch, error) {
    const busy = error instanceof BusyError;
    failures.set(id, {
      epoch,
      code: busy ? "busy" : "start",
      hint: busy ? BUSY_HINT : START_ERROR_HINT,
    });
  }

  // @state:SM-EVT-001
  // @state:SM-EVT-002
  // @state:SM-INST-003
  async function runStart(user, generation, attempt) {
    const id = user.id;
    let previousUrl = "";
    try {
      previousUrl = await controller.url(id);
    } catch {
      previousUrl = "";
    }
    try {
      await controller.start(id);
      const deadline = now() + config.startTimeoutMs;
      let launchUrl = "";
      while (now() < deadline) {
        const candidate = await controller.url(id);
        if (
          candidate &&
          candidate !== previousUrl &&
          validateLaunchUrl(candidate, user.port, config.authority)
        ) {
          launchUrl = candidate;
          break;
        }
        await sleep(pollMs);
      }
      if (!launchUrl) {
        throw new StartError("the instance did not publish a fresh launch URL in time");
      }
      let ready = false;
      while (now() < deadline) {
        if (await probe({ port: user.port, authority: config.authority })) {
          ready = true;
          break;
        }
        await sleep(pollMs);
      }
      if (!ready) throw new StartError("the instance did not start listening in time");
      const cookie = await exchange({
        port: user.port,
        launchUrl,
        authority: config.authority,
      });
      const current = records.get(id);
      if (!isCurrent(current, generation, "starting")) {
        attempt.resolve(false);
        return;
      }
      apply(id, {
        type: "start.ready",
        generation,
        cookie,
        launchUrl,
        at: now(),
      });
      failures.delete(id);
      attempt.resolve(true);
    } catch (error) {
      const failed = apply(id, {
        type: "start.failed",
        generation,
        at: now(),
      });
      let stopped = true;
      try {
        await controller.stop(id);
      } catch {
        stopped = false;
      }
      const failedGeneration = failed.record?.generation;
      if (
        stopped &&
        failedGeneration &&
        records.get(id)?.generation === failedGeneration
      ) {
        apply(id, {
          type: "stop.completed",
          generation: failedGeneration,
          at: now(),
        });
      }
      const normalized =
        error instanceof StartError || error instanceof BusyError
          ? error
          : new StartError(error?.message || "the instance could not start");
      if ((stopTokens.get(id) ?? 0) === attempt.stopToken) {
        recordFailure(id, user.epoch ?? 0, normalized);
      }
      attempt.reject(normalized);
    } finally {
      if (attempts.get(id)?.generation === generation) attempts.delete(id);
      notify(id);
    }
  }

  function beginAttempt(user) {
    const id = user.id;
    const current = records.get(id);
    if (current && current.phase !== "stopping") return null;
    failures.delete(id);
    const result = apply(id, {
      type: "start.requested",
      id,
      port: user.port,
      identityEpoch: user.epoch ?? 0,
      at: now(),
    });
    const generation = result.record.generation;
    const attempt = deferred();
    attempt.stopToken = stopTokens.get(id) ?? 0;
    attempts.set(id, { generation, promise: attempt.promise });
    enqueue(id, () => runStart(user, generation, attempt)).catch(() => {});
    return { promise: attempt.promise };
  }

  // @state:SM-INST-002
  // @state:SM-INST-004
  // @state:SM-IDENT-001
  function beginStart(user) {
    const id = user.id;
    const current = records.get(id);
    if (
      current &&
      current.phase !== "stopping" &&
      current.identityEpoch !== (user.epoch ?? 0)
    ) {
      return { wait: requestStop(id) };
    }
    if (current?.phase === "stopping") {
      // A new session may arrive while a stop is draining. The start is queued behind the
      // stop and uses a new generation; the stop completion cannot delete it.
      return beginAttempt(user);
    }
    if (current) return null;
    if (records.size >= config.maxActive) {
      let victim = null;
      for (const candidate of records.values()) {
        if (candidate.phase !== "ready" || candidate.leases > 0) continue;
        if (candidate.id === id) continue;
        if (!victim || candidate.lastActivity < victim.lastActivity) victim = candidate;
      }
      if (!victim || !config.maxActiveEvict) throw new BusyError();
      const stopPromise = requestStop(victim.id);
      return { wait: stopPromise };
    }
    return beginAttempt(user);
  }

  function requestStop(id, at = now()) {
    const current = records.get(id) || null;
    if (!current) return Promise.resolve();
    if (current.phase === "stopping" && stops.has(id)) {
      return stops.get(id).promise;
    }
    const result = apply(id, { type: "stop.requested", id, at });
    const generation = result.record.generation;
    const stop = deferred();
    stops.set(id, { generation, ...stop });
    const removeStop = () => {
      if (stops.get(id)?.generation === generation) stops.delete(id);
    };
    enqueue(id, async () => {
      try {
        await controller.stop(id);
      } catch (error) {
        // The process may still be running, so the record stays stopping and keeps its
        // capacity slot. A later stop/sweep retries it.
        removeStop();
        stop.reject(error);
        notify(id);
        return;
      }
      const retained = apply(id, {
        type: "stop.completed",
        generation,
        at: now(),
      });
      removeStop();
      stop.resolve(Boolean(retained));
      notify(id);
    }).catch(() => {});
    return stop.promise;
  }

  async function acquire(user) {
    const id = user.id;
    for (;;) {
      const current = records.get(id);
      if (current?.phase === "ready") {
        if (current.identityEpoch !== (user.epoch ?? 0)) {
          try {
            await requestStop(id);
          } catch {
            throw new StartError("the studio instance could not be reset for this account");
          }
          continue;
        }
        apply(id, { type: "lease.acquired", generation: current.generation, at: now() });
        const leased = records.get(id);
        if (isCurrent(leased, current.generation, "ready") && leased.leases > 0) {
          return makeLease(leased);
        }
        continue;
      }
      if (current?.phase === "starting") {
        const attempt = attempts.get(id);
        if (attempt && attempt.generation === current.generation) {
          await attempt.promise;
        } else {
          await waitForChange(id);
        }
        continue;
      }
      if (current?.phase === "stopping") {
        await waitForChange(id);
        continue;
      }
      const started = beginStart(user);
      if (started?.wait) {
        try {
          await started.wait;
        } catch {
          throw new StartError("an idle instance could not be retired to make room");
        }
        continue;
      }
      if (started?.promise) {
        await started.promise;
        continue;
      }
      await waitForChange(id);
    }
  }

  // Prepare requests a start without taking a lease. It is idempotent while an attempt is
  // pending or the instance is ready, and it never retries a retained failure unless the
  // caller explicitly asks for a retry.
  function prepare(user, { retry = false } = {}) {
    const id = user.id;
    const epoch = user.epoch ?? 0;
    const existing = prepares.get(id);
    const failure = failures.get(id);
    if (existing?.epoch === epoch) {
      if (!(retry && failure?.epoch === epoch)) return existing.promise;
      prepares.delete(id);
    }
    if (failure) {
      if (failure.epoch === epoch && !retry) return Promise.resolve();
      failures.delete(id);
    }
    const token = Symbol(id);
    const entry = { epoch, token, promise: null };
    prepares.set(id, entry);
    entry.promise = runPrepare(user, token)
      .catch(() => {})
      .finally(() => {
        if (prepares.get(id)?.token === token) prepares.delete(id);
      });
    return entry.promise;
  }

  async function runPrepare(user, token) {
    const id = user.id;
    const epoch = user.epoch ?? 0;
    try {
      for (;;) {
        if (prepares.get(id)?.token !== token) return;
        const current = records.get(id);
        if (current?.phase === "ready") {
          if (current.identityEpoch === epoch) return;
          await requestStop(id);
          continue;
        }
        if (current?.phase === "starting") {
          if (current.identityEpoch !== epoch) {
            await requestStop(id);
            continue;
          }
          const attempt = attempts.get(id);
          if (attempt && attempt.generation === current.generation) {
            try {
              await attempt.promise;
            } catch (error) {
              if (prepares.get(id)?.token === token) recordFailure(id, epoch, error);
              return;
            }
          } else {
            await waitForChange(id);
          }
          continue;
        }
        if (current?.phase === "stopping") {
          await waitForChange(id);
          continue;
        }
        const started = beginStart(user);
        if (started?.wait) {
          try {
            await started.wait;
          } catch (error) {
            if (prepares.get(id)?.token === token) recordFailure(id, epoch, error);
            return;
          }
          continue;
        }
        if (started?.promise) {
          try {
            await started.promise;
          } catch (error) {
            if (prepares.get(id)?.token === token) recordFailure(id, epoch, error);
            return;
          }
          continue;
        }
        await waitForChange(id);
      }
    } catch (error) {
      if (prepares.get(id)?.token === token) recordFailure(id, epoch, error);
    }
  }

  function status(user) {
    const id = user.id;
    const epoch = user.epoch ?? 0;
    const current = records.get(id);
    if (current?.phase === "ready" && current.identityEpoch === epoch) {
      return { phase: "ready", hint: READY_HINT, retryable: false };
    }
    if (current?.phase === "starting") {
      return { phase: "starting", hint: STARTING_HINT, retryable: false };
    }
    const failure = failures.get(id);
    if (failure?.epoch === epoch) {
      return { phase: "error", hint: failure.hint, retryable: true };
    }
    if (current?.phase === "stopping") {
      return { phase: "starting", hint: STARTING_HINT, retryable: false };
    }
    return { phase: "starting", hint: STARTING_HINT, retryable: false };
  }

  // @state:SM-INST-006
  // @state:SM-RECOVER-001
  async function reauth(user, lease = null) {
    const id = user.id;
    const current = records.get(id);
    if (!current || current.phase !== "ready") {
      throw new StartError("the studio instance is not ready");
    }
    if (user.epoch !== undefined && current.identityEpoch !== user.epoch) {
      throw new StartError("the studio instance belongs to a different account epoch");
    }
    const expected = lease?.generation ?? current.generation;
    if (current.generation !== expected) return "";
    const existing = reauths.get(id);
    if (existing && existing.generation === expected) return existing.promise;
    const generation = current.generation;
    const promise = (async () => {
      let cookie;
      try {
        cookie = await exchange({
          port: current.port,
          launchUrl: current.launchUrl,
          authority: config.authority,
        });
      } catch {
        const rec = records.get(id);
        if (!isCurrent(rec, generation, "ready")) return "";
        // DSH rotated its launch token (for example after a unit restart) or the cached
        // cookie is otherwise unusable. Retire this generation and start one fresh attempt;
        // the proxy makes at most one retry, so this cannot loop.
        await requestStop(id);
        const fresh = await acquire(user);
        const nextCookie = fresh.cookie;
        fresh.release();
        return nextCookie;
      }
      const result = apply(id, {
        type: "reauth.committed",
        generation,
        cookie,
      });
      if (!result.record || result.record.phase !== "ready" || result.record.generation !== generation) {
        return "";
      }
      return cookie;
    })().finally(() => {
      if (reauths.get(id)?.generation === generation) reauths.delete(id);
    });
    reauths.set(id, { generation, promise });
    return promise;
  }

  return {
    acquire,
    prepare,
    status,
    async ensure(user) {
      const lease = await acquire(user);
      return lease;
    },
    reauth,
    async stop(userId) {
      prepares.delete(userId);
      failures.delete(userId);
      stopTokens.set(userId, (stopTokens.get(userId) ?? 0) + 1);
      return requestStop(userId);
    },
    // Startup reconciliation: sessions do not survive a restart, so any unit left running
    // by a previous control-plane process is stopped before the listener opens. Calls go
    // through the same per-user chain as later starts.
    stopDetached(userId) {
      validateUserId(userId);
      return enqueue(userId, () => controller.stop(userId));
    },
    async stopAll() {
      const ids = new Set([...records.keys(), ...prepares.keys()]);
      for (const id of ids) {
        prepares.delete(id);
        failures.delete(id);
        stopTokens.set(id, (stopTokens.get(id) ?? 0) + 1);
      }
      await Promise.all([...records.keys()].map((id) => requestStop(id)));
    },
    state(userId) {
      const record = records.get(userId);
      return record ? { ...record, activeConnections: record.leases } : null;
    },
    activeCount() {
      return records.size;
    },
    activeUserIds() {
      return [...records.keys()];
    },
    // @state:SM-INST-005
    async sweep() {
      const at = now();
      const candidates = [...records.values()].filter(
        (record) =>
          record.phase === "ready" &&
          record.leases === 0 &&
          at - record.lastActivity >= idleMs,
      );
      const stopping = [];
      for (const record of candidates) {
        const current = records.get(record.id);
        if (
          !isCurrent(current, record.generation, "ready") ||
          current.leases > 0 ||
          now() - current.lastActivity < idleMs
        ) {
          continue;
        }
        stopping.push(requestStop(current.id));
      }
      await Promise.allSettled(stopping);
    },
  };
}
