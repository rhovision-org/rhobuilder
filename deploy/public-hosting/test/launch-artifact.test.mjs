import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const RUN = join(ROOT, "deploy/hosting/run.sh");

function runWrapper(directory, command) {
  const urlFile = join(directory, ".rhobuilder", "url");
  const result = spawnSync("bash", [RUN, "sh", "-c", command], {
    encoding: "utf8",
    env: { ...process.env, RHOBUILDER_URL_FILE: urlFile },
  });
  return { ...result, urlFile };
}

// @state:SM-LAUNCH-001
// @state:SM-LAUNCH-002
test("the launcher removes a stale URL and publishes its own atomically at 0600", () => {
  const directory = mkdtempSync(join(tmpdir(), "rhobuilder-launch-url-"));
  const urlFile = join(directory, ".rhobuilder", "url");
  spawnSync("mkdir", ["-p", join(directory, ".rhobuilder")]);
  writeFileSync(urlFile, "http://127.0.0.1:32000/?token=stale\n", { mode: 0o600 });

  const fresh = "http://127.0.0.1:32000/?token=fresh";
  const result = runWrapper(directory, `printf 'noise\\ndsh web: ${fresh}\\n'`);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(result.urlFile, "utf8").trim(), fresh);
  assert.equal(statSync(result.urlFile).mode & 0o777, 0o600);
  assert.deepEqual(
    readdirSync(join(directory, ".rhobuilder")).filter((name) => name.startsWith(".url.")),
    [],
    "the temporary file is renamed into place, not left behind",
  );

  const silent = runWrapper(directory, "printf 'no launch url\\n'");
  assert.equal(silent.status, 0);
  assert.equal(
    spawnSync("test", ["-e", silent.urlFile]).status,
    1,
    "a process that publishes no URL must not inherit the previous token",
  );
});
