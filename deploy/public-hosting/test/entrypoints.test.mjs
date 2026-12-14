// Entry-point separation: local launch stays local, public deployment stays a server action.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import http from "node:http";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { waitForHealth } from "../src/health-wait.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const LOCAL = join(ROOT, "launch-local.sh");
const DEPLOY = join(ROOT, "deploy-public.sh");

function run(script, args, cwd = ROOT) {
  return spawnSync("bash", [script, ...args], { cwd, encoding: "utf8" });
}

function fakeLauncher(root, { packaged }) {
  mkdirSync(join(root, "tools"), { recursive: true });
  mkdirSync(join(root, "registry"), { recursive: true });
  mkdirSync(join(root, "templates", "dapp"), { recursive: true });
  if (packaged) {
    mkdirSync(join(root, "bin"), { recursive: true });
    const binary = join(root, "bin", "rhobuilder");
    writeFileSync(binary, "#!/bin/sh\nexit 0\n");
    chmodSync(binary, 0o755);
  }
  const stub = join(root, "tools", "launch_dsh.py");
  writeFileSync(
    stub,
    `import os, sys
print("ARGS=" + " ".join(sys.argv[1:]))
print("ENV=" + os.environ.get("RHOBUILDER_ENVIRONMENT", ""))
print("REGISTRY=" + os.environ.get("RHOBUILDER_REGISTRY", ""))
`,
  );
  copyFileSync(LOCAL, join(root, "launch-local.sh"));
  chmodSync(join(root, "launch-local.sh"), 0o755);
  return join(root, "launch-local.sh");
}

test("launch-local refuses server deployment options", () => {
  for (const args of [
    ["--hosted"],
    ["--environment", "public"],
    ["--environment=private-hosted"],
    ["--public-url", "https://studio.example.com"],
    ["--trusted-host", "studio.example.com"],
    ["--tls-cert", "cert.pem"],
    ["--host", "0.0.0.0"],
  ]) {
    const result = run(LOCAL, args);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stderr, /deploy-public\.sh|docs\/src\/hosting\.md/);
  }
});

test("launch-local resolves source and packaged layouts and remains local", () => {
  for (const packaged of [false, true]) {
    const root = mkdtempSync(join(tmpdir(), "rhobuilder-local-entry-"));
    const script = fakeLauncher(root, { packaged });
    const result = run(script, ["--check"], root);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`ARGS=--root ${root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    assert.match(result.stdout, /ENV=local/);
    if (packaged) {
      assert.match(result.stdout, /--rhobuilder .*\/bin\/rhobuilder/);
      assert.match(result.stdout, /REGISTRY=.*\/registry/);
    } else {
      assert.doesNotMatch(result.stdout, /--rhobuilder/);
    }
  }
});

test("launch-local forwards a loopback host and allows explicit local environment", () => {
  const root = mkdtempSync(join(tmpdir(), "rhobuilder-local-entry-"));
  const script = fakeLauncher(root, { packaged: false });
  const result = run(
    script,
    ["--environment", "local", "--host", "127.0.0.1", "--check"],
    root,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--host 127\.0\.0\.1/);
});

test("deploy-public is an operator command with its own help and no studio path", () => {
  const help = run(DEPLOY, ["--help"]);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Deploys the public multi-user control plane/);
  assert.match(help.stdout, /--dry-run/);
  const bogus = run(DEPLOY, ["--bogus"]);
  assert.equal(bogus.status, 2);
  assert.match(bogus.stderr, /unknown argument/);
});

test("health wait checks the loopback listener with the configured public Host", async () => {
  let seenHost = "";
  const server = http.createServer((req, res) => {
    seenHost = req.headers.host || "";
    if (req.url !== "/healthz" || seenHost !== "studio.example.com") {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "rhobuilder-public" }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    assert.equal(
      await waitForHealth({
        host: "127.0.0.1",
        port,
        authority: "studio.example.com",
        timeoutMs: 1000,
        intervalMs: 10,
      }),
      true,
    );
    assert.equal(seenHost, "studio.example.com");
    assert.equal(
      await waitForHealth({
        host: "127.0.0.1",
        port,
        authority: "wrong.example.com",
        timeoutMs: 100,
        intervalMs: 10,
      }),
      false,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
