// Per-user DSH instance lifecycle. The control plane starts an isolated instance, reads its
// launch URL, exchanges the one-time token for a DSH auth cookie server-side, and proxies
// with that cookie injected. The browser never sees either credential.
import { execFile } from "node:child_process";
import http from "node:http";
import { promisify } from "node:util";

import { validateUserId } from "./registry.mjs";

const execFileAsync = promisify(execFile);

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
  const states = new Map();
  const starting = new Map();

  function touch(id) {
    const state = states.get(id);
    if (state) state.lastActivity = now();
  }

  function activeCount() {
    return states.size + [...starting.keys()].filter((id) => !states.has(id)).length;
  }

  function idleVictim(excludeId) {
    let victim = null;
    for (const [id, state] of states) {
      if (id === excludeId) continue;
      if (state.activeConnections > 0) continue;
      if (!victim || state.lastActivity < victim.state.lastActivity) {
        victim = { id, state };
      }
    }
    return victim;
  }

  async function stopAndClear(id) {
    const state = states.get(id);
    if (state) state.stopping = true;
    try {
      await controller.stop(id);
    } finally {
      states.delete(id);
    }
  }

  async function startUser(user) {
    if (states.size >= config.maxActive) {
      const victim = idleVictim(user.id);
      if (!victim || !config.maxActiveEvict) throw new BusyError();
      await stopAndClear(victim.id);
    }
    let launchUrl = "";
    let cookie = "";
    try {
      await controller.start(user.id);
      const deadline = now() + config.startTimeoutMs;
      while (now() < deadline) {
        launchUrl = await controller.url(user.id);
        if (launchUrl) break;
        await sleep(pollMs);
      }
      if (!launchUrl) {
        throw new StartError("the instance did not publish a launch URL in time");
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
      cookie = await exchange({
        port: user.port,
        launchUrl,
        authority: config.authority,
      });
      const state = {
        port: user.port,
        launchUrl,
        cookie,
        lastActivity: now(),
        activeConnections: 0,
      };
      states.set(user.id, state);
      return state;
    } catch (error) {
      try {
        await controller.stop(user.id);
      } catch {
        // The instance may not have started.
      }
      states.delete(user.id);
      if (error instanceof StartError || error instanceof BusyError) throw error;
      throw new StartError(error?.message || "the instance could not start");
    }
  }

  return {
    async ensure(user) {
      const existing = states.get(user.id);
      if (existing) {
        existing.lastActivity = now();
        return existing;
      }
      if (starting.has(user.id)) return starting.get(user.id);
      const promise = startUser(user).finally(() => starting.delete(user.id));
      starting.set(user.id, promise);
      return promise;
    },
    async reauth(user) {
      const state = states.get(user.id);
      if (!state) return (await this.ensure(user)).cookie;
      state.cookie = await exchange({
        port: state.port,
        launchUrl: state.launchUrl,
        authority: config.authority,
      });
      return state.cookie;
    },
    async stop(userId) {
      if (states.has(userId) || (await controller.status(userId)) === "active") {
        await stopAndClear(userId);
      }
    },
    async stopAll() {
      const ids = [...states.keys()];
      for (const id of ids) {
        try {
          await stopAndClear(id);
        } catch {
          // Best-effort shutdown.
        }
      }
    },
    touch,
    connectionOpen(id) {
      const state = states.get(id);
      if (!state) return;
      state.activeConnections += 1;
      state.lastActivity = now();
    },
    connectionClose(id) {
      const state = states.get(id);
      if (!state) return;
      state.activeConnections = Math.max(0, state.activeConnections - 1);
      state.lastActivity = now();
    },
    state(userId) {
      return states.get(userId) || null;
    },
    activeCount,
    async sweep() {
      const at = now();
      for (const [id, state] of [...states]) {
        if (state.activeConnections > 0) continue;
        if (at - state.lastActivity < idleMs) continue;
        try {
          await stopAndClear(id);
        } catch {
          // Retry on the next sweep.
        }
      }
    },
  };
}
