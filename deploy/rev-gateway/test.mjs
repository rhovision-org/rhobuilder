import assert from "node:assert/strict";
import { test } from "node:test";
import * as W from "./src/wallet-core.mjs";
import * as L from "./src/limits.mjs";
import { tenantLifecycleEnv } from "./src/session-env.mjs";

test("public key, REV address and registry slot agree", () => {
  const key = W.generateKey();
  const pub = W.publicKeyOf(key);
  assert.match(pub, /^04[0-9a-f]{128}$/);
  assert.match(W.revAddressOf(key), /^1111[1-9A-HJ-NP-Za-km-z]+$/);
  assert.equal(W.revAddressOf(key), W.revAddressOfPublicKey(pub));
  assert.match(W.registryUriOf(key), /^rho:id:[a-z0-9]+$/);
});

test("REV address validation accepts generated address and rejects a mutation", () => {
  const key = W.generateKey();
  const address = W.revAddressOf(key);
  assert.equal(W.isRevAddress(address), true);
  assert.equal(W.isRevAddress(address.slice(0, -1) + (address.endsWith("1") ? "2" : "1")), false);
  assert.equal(W.isRevAddress("not-a-rev-address"), false);
  assert.equal(W.isRevAddress(""), false);
});

test("challenge signatures verify and refuse a changed challenge", () => {
  const key = W.generateKey();
  const pub = W.publicKeyOf(key);
  const challenge = "rhobuilder login\nnetwork: testnet\nnonce: abc";
  const signature = W.signChallenge(key, challenge);
  assert.equal(W.verifyChallenge(pub, challenge, signature), true);
  assert.equal(W.verifyChallenge(pub, challenge + "x", signature), false);
});

test("deploy signatures verify and refuse changed data", () => {
  const key = W.generateKey();
  const pub = W.publicKeyOf(key);
  const data = {
    term: 'new return in { return!(1) }',
    timestamp: 1796212000000,
    phloPrice: 1,
    phloLimit: 2000000,
    validAfterBlockNumber: 1264,
    shardId: "/testnet",
  };
  const { deployer, signature } = W.signDeployData(data, key);
  assert.equal(deployer, pub);
  assert.equal(W.verifyDeploy(pub, data, signature), true);
  assert.equal(W.verifyDeploy(pub, { ...data, term: data.term + " " }, signature), false);
});

test("v3 keystore encryption round-trips and refuses a wrong password", async () => {
  const key = W.generateKey();
  const document = await W.encryptKeystore(key, "correct horse");
  const parsed = JSON.parse(document);
  assert.equal(parsed.version, 3);
  assert.equal(parsed.crypto.cipher, "aes-128-ctr");
  assert.equal(parsed.crypto.kdf, "scrypt");
  assert.equal(parsed.address, W.ethAddressOf(key));
  assert.doesNotMatch(document, /"secret"|correct horse/);
  assert.equal(await W.decryptKeystore(document, "correct horse"), key);
  await assert.rejects(() => W.decryptKeystore(document, "wrong password"), /wrong password/);
  await assert.rejects(() => W.encryptKeystore(key, "short"), /at least 8/);
});

test("v3 keystore rejects a non-scrypt or non-CTR cipher", async () => {
  const key = W.generateKey();
  const parsed = JSON.parse(await W.encryptKeystore(key, "correct horse"));
  parsed.crypto.cipher = "aes-256-gcm";
  await assert.rejects(() => W.decryptKeystore(parsed, "correct horse"), /unsupported/);
});

test("tenant lifecycle env exposes the public account URL and idle window", () => {
  assert.deepEqual(tenantLifecycleEnv({ publicHost: "build.rholo.org", idleMinutes: 30 }), [
    "RHOBUILDER_ACCOUNT_URL=https://build.rholo.org/",
    "RHOBUILDER_IDLE_MINUTES=30",
  ]);
});

test("tenant lifecycle env rejects invalid hosts and idle values", () => {
  assert.deepEqual(tenantLifecycleEnv({ publicHost: "bad host", idleMinutes: 30 }), []);
  assert.deepEqual(tenantLifecycleEnv({ publicHost: "evil..example", idleMinutes: 30 }), []);
  assert.deepEqual(tenantLifecycleEnv({ publicHost: "", idleMinutes: 30 }), []);
  assert.deepEqual(tenantLifecycleEnv({ publicHost: "build.rholo.org", idleMinutes: 0 }), [
    "RHOBUILDER_ACCOUNT_URL=https://build.rholo.org/",
  ]);
  assert.deepEqual(tenantLifecycleEnv({ publicHost: "build.rholo.org", idleMinutes: 1.5 }), [
    "RHOBUILDER_ACCOUNT_URL=https://build.rholo.org/",
  ]);
});

test("canonical JSON is stable and vault terms carry no escaped payload", () => {
  assert.equal(W.canonicalJson({ b: 1, a: 2 }), W.canonicalJson({ a: 2, b: 1 }));
  const value = W.base64Utf8(W.canonicalJson({ format: "rhobuilder.vault/v1", files: {} }));
  const term = W.vaultDeployTerm(3, value);
  assert.match(value, /^[A-Za-z0-9+/]+=*$/);
  assert.ok(term.includes(`(3, "${value}")`));
});

test("an Ethereum account derives the same REV address as its key", () => {
  const key = W.generateKey();
  const eth = W.ethAddressOf(key);
  assert.equal(W.revAddressOfEthAddress(eth), W.revAddressOf(key));
  assert.equal(W.revAddressOfEthAddress(`0x${eth}`), W.revAddressOf(key));
  assert.equal(W.isEthAddress(eth), true);
  assert.equal(W.isEthAddress("0x1234"), false);
});

test("injected wallet discovery prefers Brave and only requests accounts", async () => {
  const brave = {
    isBraveWallet: true,
    isMetaMask: true,
    request: async () => ["0xABC"],
  };
  const metamask = { isMetaMask: true, request: async () => ["0xdef"] };
  const picked = W.detectInjectedProvider({ ethereum: { providers: [metamask, brave] } });
  assert.equal(picked.kind, "brave");
  assert.equal(await W.requestInjectedAccounts(brave), "0xabc");
  assert.equal(W.detectInjectedProvider({}), null);
  await assert.rejects(
    () =>
      W.requestInjectedAccounts({
        request: async () => {
          throw { code: 4001 };
        },
      }),
    /rejected/,
  );
});

test("the faucet flow waits for a balance increase", async () => {
  const states = [];
  const result = await W.runFaucetFlow({
    request: async () => ({ deployId: "abc", amount: 30000000 }),
    readBalance: async () => ({ balanceDrops: 42 }),
    pollMs: 1,
    timeoutMs: 1000,
    sleep: async () => {},
    onState: (next) => states.push(next.state),
  });
  assert.equal(result.state, "funded");
  assert.deepEqual(states, ["requesting", "accepted", "waiting", "funded"]);
});

test("clientIp ignores a spoofed X-Forwarded-For from an untrusted peer", () => {
  const req = {
    socket: { remoteAddress: "203.0.113.9" },
    headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.7" },
  };
  assert.equal(L.clientIp(req, { trustedProxy: "loopback" }), "203.0.113.9");
});

test("clientIp uses the proxy-appended hop only from a trusted peer", () => {
  const forwarded = {
    socket: { remoteAddress: "127.0.0.1" },
    headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.7" },
  };
  assert.equal(L.clientIp(forwarded, { trustedProxy: "loopback" }), "198.51.100.7");
  const real = {
    socket: { remoteAddress: "127.0.0.1" },
    headers: { "x-real-ip": "198.51.100.8" },
  };
  assert.equal(L.clientIp(real, { trustedProxy: "loopback" }), "198.51.100.8");
});

test("sameOrigin requires a matching Origin for state-changing requests", () => {
  assert.equal(
    L.sameOrigin({ headers: {} }, { publicHost: "build.test", requireOrigin: false }),
    true,
  );
  assert.equal(
    L.sameOrigin({ headers: {} }, { publicHost: "build.test", requireOrigin: true }),
    false,
  );
  assert.equal(
    L.sameOrigin(
      { headers: { origin: "https://build.test" } },
      { publicHost: "build.test", requireOrigin: true },
    ),
    true,
  );
  assert.equal(
    L.sameOrigin(
      { headers: { origin: "https://evil.test" } },
      { publicHost: "build.test", requireOrigin: true },
    ),
    false,
  );
  assert.equal(L.sameOrigin({ headers: { origin: "not a url" } }, { publicHost: "build.test" }), false);
});

test("rateLimit blocks at the limit and reports a retry", () => {
  let hits = [];
  let now = 1000;
  for (let i = 0; i < 3; i += 1) {
    const result = L.rateLimit(hits, now, { windowMs: 10_000, limit: 3 });
    assert.equal(result.allowed, true);
    hits = result.hits;
    now += 100;
  }
  const blocked = L.rateLimit(hits, now, { windowMs: 10_000, limit: 3 });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfter >= 1);
  const after = L.rateLimit(blocked.hits, now + 20_000, { windowMs: 10_000, limit: 3 });
  assert.equal(after.allowed, true);
});
