// Pure request-identity and rate-limit helpers. Keeping these out of server.mjs lets the
// tests exercise spoofed X-Forwarded-For, missing Origin and window rollover without a
// listening server or a live node.

export function isLoopback(address) {
  const text = String(address || "").toLowerCase();
  return text === "127.0.0.1" || text === "::1" || text === "::ffff:127.0.0.1";
}

/**
 * The client identity for rate limiting. Forwarded headers are trusted only from a
 * configured proxy peer; nginx appends the real peer to X-Forwarded-For, so the last entry
 * is used, never the client-supplied first one.
 */
export function clientIp(req, { trustedProxy = "loopback" } = {}) {
  const peer = req?.socket?.remoteAddress || "";
  const trusted = trustedProxy === "any" || (trustedProxy === "loopback" && isLoopback(peer));
  if (trusted) {
    const real = String(req?.headers?.["x-real-ip"] || "").trim();
    if (real) return real;
    const forwarded = String(req?.headers?.["x-forwarded-for"] || "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (forwarded.length) return forwarded[forwarded.length - 1];
    const cloudflare = String(req?.headers?.["cf-connecting-ip"] || "").trim();
    if (cloudflare) return cloudflare;
  }
  return peer || "unknown";
}

/**
 * The Origin fence. A missing Origin is tolerated for a same-origin GET (some browsers omit
 * it), but a state-changing POST requires a present, matching Origin.
 */
export function sameOrigin(req, { publicHost = "", requireOrigin = false } = {}) {
  const origin = req?.headers?.origin;
  if (!origin) return !requireOrigin;
  try {
    return new URL(origin).host.toLowerCase() === String(publicHost).toLowerCase();
  } catch {
    return false;
  }
}

/**
 * A sliding-window rate limit. `hits` is the previous list of timestamps. Returns the
 * retained hits and, when blocked, a retry-after in seconds.
 */
export function rateLimit(hits, now, { windowMs, limit }) {
  const recent = (Array.isArray(hits) ? hits : []).filter((at) => now - at < windowMs);
  if (recent.length >= limit) {
    const oldest = recent[0] ?? now;
    return {
      allowed: false,
      hits: recent,
      retryAfter: Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000)),
    };
  }
  recent.push(now);
  return { allowed: true, hits: recent, retryAfter: 0 };
}
