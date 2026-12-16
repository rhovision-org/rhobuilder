// Process-level public control-plane test: spawn the real internal runtime from a config,
// with real HTTP OAuth/mock IdP, fake DSH upstreams and a fake instance helper executable.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createAccountStore } from "../src/accounts.mjs";
import {
  cookiePair,
  request,
  sessionCookieFor,
  startFakeDsh,
  startMockIdp,
  tempUser,
  HOST,
  ORIGIN,
} from "./support.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const HELPER = `import { readFileSync, renameSync, writeFileSync } from 'node:fs';
const [mapPath, action, id] = process.argv.slice(2);
let map;
try { map = JSON.parse(readFileSync(mapPath, 'utf8')); } catch { process.exit(3); }
if (!map[id]) process.exit(3);
const save = () => {
  const temp = mapPath + '.tmp';
  writeFileSync(temp, JSON.stringify(map), { mode: 0o600 });
  renameSync(temp, mapPath);
};
if (action === 'start') { map[id].active = true; save(); console.log('started'); }
else if (action === 'stop') { map[id].active = false; save(); console.log('stopped'); }
else if (action === 'status') { const on = map[id].active; console.log(on ? 'active' : 'inactive'); process.exit(on ? 0 : 3); }
else if (action === 'url') { if (!map[id].active) process.exit(3); console.log(map[id].launchUrl); }
else process.exit(2);
`;

async function waitHealthy(port, child, output) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`control plane exited ${child.exitCode}: ${output.text}`);
    }
    try {
      const res = await request(port, "/healthz");
      if (res.status === 200) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`control plane did not become healthy: ${output.text}`);
}

// @access:T-HOST-9
test("the public control-plane runtime starts the service and routes real OAuth sessions", async () => {
  const directory = mkdtempSync(join(tmpdir(), "rhobuilder-public-process-"));
  const idp = await startMockIdp({
    clients: { "github-client": "c".repeat(32), "google-client": "c".repeat(32) },
  });
  const dshAlice = await startFakeDsh("alice");
  const dshBob = await startFakeDsh("bob");
  const alice = tempUser("alice", dshAlice.port, { provider: "github" });
  const bob = tempUser("bob", dshBob.port, {
    provider: "google",
    email: "bob@example.com",
  });
  const stateDir = join(directory, "state");
  const accountsFile = join(stateDir, "accounts.sqlite3");
  const accountStore = createAccountStore({ file: accountsFile });
  accountStore.importLegacy(alice);
  accountStore.importLegacy(bob);
  accountStore.close();
  const sessionSecret = join(directory, "session-secret");
  const clientSecret = join(directory, "client-secret");
  writeFileSync(sessionSecret, "s".repeat(64), { mode: 0o600 });
  writeFileSync(clientSecret, "c".repeat(32), { mode: 0o600 });
  chmodSync(sessionSecret, 0o600);
  chmodSync(clientSecret, 0o600);
  const helperPath = join(directory, "fake-helper.mjs");
  const mapPath = join(directory, "instances.json");
  writeFileSync(helperPath, HELPER, { mode: 0o700 });
  writeFileSync(
    mapPath,
    JSON.stringify({
      alice: { active: false, launchUrl: dshAlice.launchUrl },
      bob: { active: false, launchUrl: dshBob.launchUrl },
    }),
  );
  const port = await freePort();
  const configPath = join(directory, "public.json");
  writeFileSync(
    configPath,
    JSON.stringify(
      {
        publicUrl: "http://studio.test",
        listen: `127.0.0.1:${port}`,
        stateDir,
        accountsFile,
        sessionSecretFile: sessionSecret,
        idleMinutes: 5,
        maxActive: 4,
        startTimeoutMs: 5000,
        pollMs: 20,
        oauth: {
          github: {
            clientId: "github-client",
            clientSecretFile: clientSecret,
            authorizeUrl: `${idp.url}/authorize`,
            tokenUrl: `${idp.url}/token`,
            userUrl: `${idp.url}/user`,
            emailsUrl: `${idp.url}/emails`,
          },
          google: {
            clientId: "google-client",
            clientSecretFile: clientSecret,
            authorizeUrl: `${idp.url}/authorize`,
            tokenUrl: `${idp.url}/token`,
            userUrl: `${idp.url}/user`,
          },
        },
        instance: {
          helper: [process.execPath, helperPath, mapPath],
          runtimeEnvDir: join(stateDir, "accounts"),
        },
      },
      null,
      2,
    ),
    { mode: 0o640 },
  );

  const output = { text: "" };
  const child = spawn(
    "/bin/bash",
    [join(ROOT, "deploy/public-hosting/run-control-plane.sh"), "--config", configPath],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        PATH: `${dirname(process.execPath)}:${process.env.PATH || ""}`,
        RHOBUILDER_PUBLIC_ALLOW_HTTP: "1",
      },
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.stdout.on("data", (chunk) => {
    output.text += String(chunk);
  });
  child.stderr.on("data", (chunk) => {
    output.text += String(chunk);
  });

  const stop = async () => {
    if (child.exitCode !== null) return;
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // already gone
    }
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // already gone
        }
        resolve();
      }, 2000);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  };

  try {
    await waitHealthy(port, child, output);
    const control = { port };
    const aliceSession = await sessionCookieFor(control, idp, alice, "github");
    assert.ok(aliceSession.cookie);
    const bobSession = await sessionCookieFor(control, idp, bob, "google");

    const aliceHealth = await request(port, "/rhobuilder/api/health", {
      headers: { cookie: aliceSession.cookie, accept: "application/json" },
    });
    assert.equal(aliceHealth.status, 200);
    assert.equal(aliceHealth.json.upstream, "alice");
    const bobHealth = await request(port, "/rhobuilder/api/health", {
      headers: { cookie: bobSession.cookie, accept: "application/json" },
    });
    assert.equal(bobHealth.json.upstream, "bob");

    const echo = await request(port, "/echo", {
      method: "POST",
      headers: { cookie: aliceSession.cookie, origin: ORIGIN, accept: "application/json" },
      body: { via: "process", apiKey: "sk-control-plane-canary" },
    });
    assert.equal(echo.status, 200);
    assert.equal(echo.json.upstream, "alice");
    assert.equal(echo.json.host, HOST);
    assert.equal(echo.json.sawPublicCookie, false);
    assert.doesNotMatch(output.text, /sk-control-plane-canary/);
    assert.doesNotMatch(output.text, /c{32}|s{64}/);

    const map = JSON.parse(readFileSync(mapPath, "utf8"));
    assert.equal(map.alice.active, true);
    assert.equal(map.bob.active, true);

    const signOut = await request(port, "/rhobuilder/api/session/sign-out", {
      method: "POST",
      headers: { cookie: aliceSession.cookie, origin: ORIGIN, accept: "application/json" },
    });
    assert.equal(signOut.status, 200);
    assert.match(signOut.headers["set-cookie"].join(";"), /rb_public_session=;/);
    const after = await request(port, "/rhobuilder/api/health", {
      headers: { cookie: aliceSession.cookie, accept: "application/json" },
    });
    assert.equal(after.status, 401);
  } finally {
    await stop();
    await dshAlice.close();
    await dshBob.close();
    await idp.close();
  }
});
