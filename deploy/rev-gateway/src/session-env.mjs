// Public hosted facts passed to a tenant so the studio can explain its own
// lifecycle. These values are not secrets: the account URL is the public
// sign-in page and the idle window is the gateway's documented sweep.

const HOSTNAME = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;

export function tenantLifecycleEnv({ publicHost, idleMinutes } = {}) {
  const host = String(publicHost ?? "").trim().toLowerCase();
  if (!HOSTNAME.test(host) || host.includes("..")) return [];
  const lines = [`RHOBUILDER_ACCOUNT_URL=https://${host}/`];
  const idle = Number(idleMinutes);
  if (Number.isInteger(idle) && idle > 0) {
    lines.push(`RHOBUILDER_IDLE_MINUTES=${idle}`);
  }
  return lines;
}
