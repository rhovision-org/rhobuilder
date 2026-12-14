// OAuth 2.0 authorization-code + PKCE for GitHub and Google, implemented with Node's
// built-in fetch. No client secrets or tokens are ever logged or sent to the browser.
import { createHash, randomBytes } from "node:crypto";

export class OAuthError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "OAuthError";
    this.code = code;
    this.publicMessage = message;
  }
}

export function randomToken(bytes = 24) {
  return randomBytes(bytes).toString("base64url");
}

export function pkcePair() {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function authorizationUrl(provider, { state, challenge, nonce }) {
  const url = new URL(provider.authorizeUrl);
  url.searchParams.set("client_id", provider.clientId);
  url.searchParams.set("redirect_uri", provider.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", provider.scopes.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (provider.name === "google" && nonce) url.searchParams.set("nonce", nonce);
  return url.toString();
}

async function jsonOrThrow(response, code, message) {
  let data;
  try {
    data = await response.json();
  } catch {
    throw new OAuthError(code, message);
  }
  return data;
}

export async function exchangeCode(provider, { code, verifier, fetchImpl = fetch }) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: provider.redirectUri,
    client_id: provider.clientId,
    client_secret: provider.clientSecret,
    code_verifier: verifier,
  });
  let response;
  try {
    response = await fetchImpl(provider.tokenUrl, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": "rhobuilder-public",
      },
      body: body.toString(),
    });
  } catch {
    throw new OAuthError("token_unreachable", "The sign-in provider is unreachable.");
  }
  const data = await jsonOrThrow(
    response,
    "token_exchange",
    "The sign-in provider returned an invalid token response.",
  );
  if (!response.ok || data.error || !data.access_token) {
    throw new OAuthError(
      "token_exchange",
      data.error_description || "The sign-in provider refused the authorization.",
    );
  }
  return String(data.access_token);
}

async function getJson(url, accessToken, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(url, {
      headers: {
        accept: "application/json",
        authorization: `Bearer ${accessToken}`,
        "user-agent": "rhobuilder-public",
      },
    });
  } catch {
    throw new OAuthError("profile_unreachable", "The sign-in provider is unreachable.");
  }
  if (!response.ok) {
    throw new OAuthError("profile", "The sign-in provider refused the profile request.");
  }
  return jsonOrThrow(
    response,
    "profile",
    "The sign-in provider returned an invalid profile response.",
  );
}

export async function fetchIdentity(provider, { accessToken, fetchImpl = fetch }) {
  if (provider.name === "github") {
    const user = await getJson(provider.userUrl, accessToken, fetchImpl);
    if (!user || user.id === undefined) {
      throw new OAuthError("profile", "GitHub did not return an account id.");
    }
    let email = "";
    if (provider.emailsUrl) {
      const emails = provider.emailsUrl
        ? await getJson(provider.emailsUrl, accessToken, fetchImpl)
        : [];
      const verified = (Array.isArray(emails) ? emails : []).filter(
        (row) => row && row.verified === true && typeof row.email === "string",
      );
      const primary = verified.find((row) => row.primary === true) || verified[0];
      email = primary ? primary.email : "";
    }
    if (!email) {
      throw new OAuthError(
        "email_not_verified",
        "Your GitHub account has no verified email address.",
      );
    }
    return {
      provider: "github",
      subject: String(user.id),
      email: email.toLowerCase(),
      emailVerified: true,
      displayName: String(user.name || user.login || email),
      login: user.login ? String(user.login) : undefined,
    };
  }
  if (provider.name === "google") {
    const user = await getJson(provider.userUrl, accessToken, fetchImpl);
    if (!user || !user.sub) {
      throw new OAuthError("profile", "Google did not return an account id.");
    }
    return {
      provider: "google",
      subject: String(user.sub),
      email: String(user.email || "").toLowerCase(),
      emailVerified: user.email_verified === true,
      displayName: String(user.name || user.email || ""),
    };
  }
  throw new OAuthError("provider", "Unsupported sign-in provider.");
}
