// Wait for a freshly started public control plane to answer /healthz on its loopback
// listener with the configured public Host authority. Used by deploy-public.sh.
import http from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

function endpoint(raw) {
  let publicUrl;
  try {
    publicUrl = new URL(String(raw?.publicUrl || ""));
  } catch {
    throw new Error("health-wait: publicUrl is missing or invalid");
  }
  const text = String(raw?.listen || "127.0.0.1:3090");
  const index = text.lastIndexOf(":");
  if (index < 1) throw new Error("health-wait: listen must be host:port");
  const host = text.slice(0, index).replace(/^\[|\]$/g, "");
  const port = Number(text.slice(index + 1));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("health-wait: listen port is invalid");
  }
  return { host, port, authority: publicUrl.host };
}

function probe({ host, port, authority, timeoutMs }) {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host,
        port,
        path: "/healthz",
        method: "GET",
        headers: { Host: authority },
        timeout: timeoutMs,
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          let document = null;
          try {
            document = JSON.parse(body);
          } catch {
            // Not the control plane's document.
          }
          resolve(
            res.statusCode === 200 &&
              document?.ok === true &&
              document?.service === "rhobuilder-public",
          );
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", () => resolve(false));
    req.end();
  });
}

export async function waitForHealth({
  host,
  port,
  authority,
  timeoutMs = 15000,
  intervalMs = 200,
  probeFn = probe,
}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await probeFn({ host, port, authority, timeoutMs: Math.min(2000, timeoutMs) })) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return false;
}

export function endpointFromConfig(raw) {
  return endpoint(raw);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const index = process.argv.indexOf("--config");
  const path = index >= 0 ? process.argv[index + 1] : "";
  if (!path) {
    console.error("health-wait: --config <path> is required");
    process.exit(2);
  }
  let config;
  let target;
  try {
    config = JSON.parse(readFileSync(path, "utf8"));
    target = endpoint(config);
  } catch (error) {
    console.error(`health-wait: ${error.message}`);
    process.exit(2);
  }
  const timeoutIndex = process.argv.indexOf("--timeout-ms");
  const timeoutMs =
    timeoutIndex >= 0 ? Number(process.argv[timeoutIndex + 1]) : 15000;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1) {
    console.error("health-wait: --timeout-ms must be a positive number");
    process.exit(2);
  }
  const healthy = await waitForHealth({ ...target, timeoutMs });
  if (!healthy) {
    console.error(
      `health-wait: rhobuilder-public did not answer /healthz at ${target.host}:${target.port} as ${target.authority}`,
    );
    process.exit(1);
  }
  console.log(
    `rhobuilder-public is healthy at ${target.host}:${target.port} (Host: ${target.authority})`,
  );
}
