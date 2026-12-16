// Static contract tests for the public-hosting deployment artifacts. External tools
// (systemd-analyze, nginx -t, shellcheck) are exercised by scripts/check-artifacts.sh.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { normalizeConfig } from "../src/config.mjs";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

function read(relative) {
  return readFileSync(join(ROOT, relative), "utf8");
}

function directive(unit, name) {
  const lines = unit.split("\n").filter((line) => line.startsWith(`${name}=`));
  return lines;
}

function assertExecutable(relative) {
  const mode = statSync(join(ROOT, relative)).mode;
  assert.ok((mode & 0o111) !== 0, `${relative} must be executable`);
}

// @access:T-HOST-10
test("public hosting artifacts match the launcher, config and helper contract", () => {
  const publicUnit = read("deploy/public-hosting/systemd/rhobuilder-public.service");
  const instanceUnit = read(
    "deploy/public-hosting/systemd/rhobuilder-public-instance@.service",
  );
  const launcher = read("deploy/public-hosting/run-control-plane.sh");
  const deploy = read("deploy-public.sh");
  const shim = read("launch-rhobuilder-public.sh");
  const install = read("deploy/public-hosting/install.sh");
  const sudoers = read("deploy/public-hosting/sudoers.example");
  const nginx = read("deploy/public-hosting/nginx.conf.example");
  const helper = read("deploy/public-hosting/instancectl.py");
  const example = JSON.parse(read("deploy/public-hosting/public.json.example"));

  // Internal runtime, operator deploy script and installer.
  assert.match(launcher, /^#!\/bin\/bash/);
  assert.match(launcher, /set -euo pipefail/);
  assert.match(launcher, /NODE_MAJOR.*-lt 24/);
  assert.match(launcher, /launch-check\.mjs" --config "\$CONFIG"/);
  assert.match(launcher, /server\.mjs" --config "\$CONFIG"/);
  assert.match(launcher, /--check/);
  assert.match(deploy, /^#!\/bin\/bash/);
  assert.match(deploy, /EUID -ne 0/);
  assert.match(deploy, /INSTALL_ROOT=\/opt\/rhobuilder/);
  assert.match(deploy, /deploy\/public-hosting\/install\.sh/);
  assert.match(deploy, /systemctl restart rhobuilder-public/);
  assert.match(deploy, /health-wait\.mjs/);
  assert.doesNotMatch(deploy, /server\.mjs/);
  assert.ok(
    deploy.lastIndexOf('"$ROOT/deploy/public-hosting/install.sh"') <
      deploy.lastIndexOf("systemctl restart rhobuilder-public"),
    "deployment installs units before restarting the service",
  );
  assert.ok(
    deploy.lastIndexOf("systemctl restart rhobuilder-public") <
      deploy.lastIndexOf("health-wait.mjs"),
    "deployment checks health after restarting the service",
  );
  assert.match(shim, /run-control-plane\.sh/);
  assert.match(shim, /compatibility shim/i);
  assert.match(install, /^#!\/bin\/bash/);
  assert.match(install, /EUID -ne 0/);
  assert.match(install, /rhobuilder-instancectl/);
  assert.match(install, /sudoers\.d\/rhobuilder-public/);
  assert.match(install, /visudo -cf/);
  for (const unit of ["rhobuilder-public.service", "rhobuilder-public-instance@.service"]) {
    assert.match(install, new RegExp(unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  for (const file of [
    "launch-local.sh",
    "deploy-public.sh",
    "deploy/public-hosting/run-control-plane.sh",
    "launch-rhobuilder-public.sh",
    "deploy/public-hosting/install.sh",
    "deploy/public-hosting/instancectl.py",
    "deploy/public-hosting/admin.mjs",
  ]) {
    assertExecutable(file);
  }

  // Control-plane service unit.
  assert.match(publicUnit, /^User=rhobuilder-public$/m);
  assert.match(publicUnit, /^Group=rhobuilder-public$/m);
  assert.match(
    publicUnit,
    /^ExecStart=\/opt\/rhobuilder\/deploy\/public-hosting\/run-control-plane\.sh --config \/etc\/rhobuilder\/public\.json$/m,
  );
  assert.match(publicUnit, /^ProtectSystem=strict$/m);
  assert.match(publicUnit, /^ProtectHome=read-only$/m);
  assert.match(publicUnit, /^ReadWritePaths=\/var\/lib\/rhobuilder-public$/m);
  assert.match(publicUnit, /^ReadOnlyPaths=\/etc\/rhobuilder$/m);
  assert.match(publicUnit, /^PrivateTmp=true$/m);
  assert.match(publicUnit, /^LimitCORE=0$/m);
  assert.match(publicUnit, /^ProtectProc=invisible$/m);
  assert.match(publicUnit, /^ProcSubset=pid$/m);
  assert.match(publicUnit, /^Restart=on-failure$/m);

  // Per-user instance unit: transient systemd UID and private state directory.
  assert.match(instanceUnit, /^DynamicUser=yes$/m);
  assert.match(instanceUnit, /^StateDirectory=rhobuilder-instance-%i$/m);
  assert.match(instanceUnit, /^StateDirectoryMode=0700$/m);
  assert.doesNotMatch(instanceUnit, /^User=/m);
  assert.doesNotMatch(instanceUnit, /^Group=/m);
  assert.match(
    instanceUnit,
    /^EnvironmentFile=\/var\/lib\/rhobuilder-public\/accounts\/%i\.env$/m,
  );
  assert.match(instanceUnit, /^Environment=RHOBUILDER_ENVIRONMENT=public$/m);
  assert.match(instanceUnit, /^Environment=RHOBUILDER_HOSTED=1$/m);
  assert.match(instanceUnit, /^Environment=RHOBUILDER_PUBLIC_INSTANCE=1$/m);
  assert.doesNotMatch(instanceUnit, /Environment=RHOBUILDER_URL_FILE=/);
  assert.match(instanceUnit, /^MemoryMax=1500M$/m);
  assert.match(instanceUnit, /^TasksMax=256$/m);
  assert.match(instanceUnit, /^CPUQuota=100%$/m);
  assert.match(instanceUnit, /^NoNewPrivileges=true$/m);
  assert.match(instanceUnit, /^LimitCORE=0$/m);
  assert.match(instanceUnit, /^ProtectProc=invisible$/m);
  assert.match(instanceUnit, /^ProcSubset=pid$/m);
  assert.match(instanceUnit, /^ProtectSystem=strict$/m);
  assert.match(instanceUnit, /^ProtectHome=read-only$/m);
  assert.doesNotMatch(instanceUnit, /ReadWritePaths=.*\/opt\/rhobuilder\/docs\/book/);
  assert.match(instanceUnit, /^CapabilityBoundingSet=$/m);
  assert.doesNotMatch(instanceUnit, /DEEPSEEK_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY/);
  assert.doesNotMatch(instanceUnit, /--host (0\.0\.0\.0|::)/);

  const execLine = directive(instanceUnit, "ExecStart")[0];
  assert.ok(execLine, "instance unit needs ExecStart");
  assert.match(execLine, /\/opt\/rhobuilder\/deploy\/hosting\/run\.sh/);
  assert.match(execLine, /\/opt\/rhobuilder\/tools\/launch-rhobuilder\.sh web/);
  assert.match(execLine, /--hosted/);
  assert.match(execLine, /--environment public/);
  assert.match(execLine, /--dsh-home \$\{STATE_DIRECTORY\}\/\.dsh/);
  assert.match(execLine, /--workspace \$\{STATE_DIRECTORY\}\/workspace/);
  assert.match(execLine, /--host 127\.0\.0\.1/);
  assert.match(execLine, /--port \$\{RHOBUILDER_PORT\}/);
  assert.match(execLine, /--no-open/);
  assert.match(execLine, /--public-url \$\{RHOBUILDER_PUBLIC_URL\}/);
  assert.match(execLine, /--trusted-host \$\{RHOBUILDER_TRUSTED_HOST\}/);
  assert.match(execLine, /--no-docs-build/);

  const help = spawnSync(
    process.env.PYTHON || "python3",
    [join(ROOT, "tools/launch_dsh.py"), "--help"],
    { encoding: "utf8" },
  );
  assert.equal(help.status, 0, help.stderr);
  const flags = new Set((execLine.match(/--[a-z][a-z-]+/g) || []));
  assert.ok(flags.size >= 8);
  for (const flag of flags) {
    assert.ok(help.stdout.includes(flag), `launch_dsh.py does not accept ${flag}`);
  }

  // Config example and defaults align with the units, helper and sudoers.
  assert.equal(example.sessionSecretFile, "/etc/rhobuilder/public-session-secret");
  assert.equal(example.sessionSecret, undefined);
  assert.equal(example.startingInterstitial, true);
  assert.deepEqual(example.adminEmails, []);
  assert.deepEqual(example.adminSubjects, []);
  for (const row of Object.values(example.oauth)) {
    assert.ok(row.clientSecretFile);
    assert.equal(row.clientSecret, undefined);
  }
  const config = normalizeConfig({
    ...example,
    sessionSecret: "s".repeat(48),
    oauth: {
      github: { ...example.oauth.github, clientSecret: "c".repeat(32) },
    },
  });
  assert.equal(config.authority, "studio.example.com");
  assert.equal(config.listen.host, "127.0.0.1");
  assert.equal(config.listen.port, 3090);
  assert.equal(config.accountsFile, "/var/lib/rhobuilder-public/accounts.sqlite3");
  assert.equal(config.runtimeEnvDir, "/var/lib/rhobuilder-public/accounts");
  assert.deepEqual(config.instance.helperCommand, [
    "/usr/bin/sudo",
    "-n",
    "/usr/local/libexec/rhobuilder-instancectl",
  ]);
  assert.ok(config.portRange[0] >= 1024 && config.portRange[1] > config.portRange[0]);

  const helperPath = config.instance.helperCommand.at(-1);
  const sudoLines = sudoers
    .split("\n")
    .filter((line) => line.startsWith("rhobuilder-public "));
  assert.equal(sudoLines.length, 4);
  for (const action of ["start", "stop", "status", "url"]) {
    assert.ok(
      sudoLines.some((line) => line.includes(`${helperPath} ${action} *`)),
      `sudoers is missing ${action}`,
    );
  }
  assert.match(helper, /^ENV_DIR = Path\("\/var\/lib\/rhobuilder-public\/accounts"\)$/m);
  assert.match(helper, /^STATE_ROOT = Path\("\/var\/lib\/private"\)$/m);
  assert.match(helper, /^SYSTEMCTL = "\/bin\/systemctl"$/m);
  assert.match(helper, /^ACTIONS = \{"start", "stop", "status", "url"\}$/m);
  assert.doesNotMatch(helper, /useradd|chown/i);

  // nginx example matches the public authority and control-plane listener.
  assert.match(nginx, new RegExp(`server_name ${config.authority};`));
  assert.match(nginx, /proxy_pass http:\/\/127\.0\.0\.1:3090;/);
  assert.match(nginx, /proxy_set_header Host \$host;/);
  assert.match(nginx, /proxy_set_header Upgrade \$http_upgrade;/);
  assert.match(nginx, /proxy_set_header Connection \$connection_upgrade;/);
  assert.match(nginx, /ssl_certificate\s+/);
  assert.match(nginx, /ssl_certificate_key\s+/);
  assert.match(nginx, /client_max_body_size 8m;/);
  assert.doesNotMatch(nginx, /listen 0\.0\.0\.0/);
  assert.match(nginx, /return 301 https:\/\/\$host\$request_uri;/);
});
