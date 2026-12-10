// Shared wallet/crypto primitives for the REV gateway.  This module is used by
// the Node broker and bundled into the browser wallet; it never touches a key
// on the server and it has no Node-only imports.

import { secp256k1 } from "@noble/curves/secp256k1.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { scryptAsync } from "@noble/hashes/scrypt.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { keccak_256 } from "@noble/hashes/sha3.js";

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ZBASE32 = "ybndrfg8ejkmcpqxot1uwisza345h769";
const enc = new TextEncoder();
const dec = new TextDecoder();

export const hex = (bytes) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export function unhex(value) {
  const text = String(value).trim().replace(/^0x/, "");
  if (!/^[0-9a-fA-F]*$/.test(text) || text.length % 2) throw new Error("not base16");
  return new Uint8Array((text.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
}

export const utf8 = (text) => enc.encode(text);
export const fromUtf8 = (bytes) => dec.decode(bytes);
export const sha256Bytes = (bytes) => sha256(bytes);
export const sha256Hex = (text) => hex(sha256(utf8(text)));
export const blake2b256 = (bytes) => blake2b(bytes, { dkLen: 32 });

export function bytesToBase64(bytes) {
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function base64ToBytes(text) {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(text, "base64"));
  const binary = atob(text);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export const base64Utf8 = (text) => bytesToBase64(utf8(text));
export const utf8FromBase64 = (text) => fromUtf8(base64ToBytes(text));

export function generateKey() {
  return hex(secp256k1.utils.randomSecretKey());
}

export function publicKeyOf(secretHex) {
  return hex(secp256k1.getPublicKey(unhex(secretHex), false));
}

export function publicKeyBytes(publicKeyHex) {
  const bytes = unhex(publicKeyHex);
  if (bytes.length !== 65 || bytes[0] !== 4) throw new Error("expected an uncompressed 65-byte public key");
  return bytes;
}

function randomBytes(length) {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

function concatBytes(...parts) {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** The Ethereum address field carried in a v3 keystore (not the REV address). */
export function ethAddressOfPublicKey(publicKeyHex) {
  return hex(keccak_256(publicKeyBytes(publicKeyHex).slice(1))).slice(-40);
}

export const ethAddressOf = (secretHex) => ethAddressOfPublicKey(publicKeyOf(secretHex));

const SCRYPT = { N: 1 << 14, r: 8, p: 1, dkLen: 32 };

/**
 * Encrypt a 32-byte key into a Web3 v3 keystore, matching the Rust wallet import:
 * scrypt-derived key, AES-128-CTR (full 128-bit counter) and a keccak MAC.
 * The password and plaintext never leave the browser page.
 */
export async function encryptKeystore(secretHex, password, addressHex = "") {
  const secret = unhex(secretHex);
  if (secret.length !== 32) throw new Error("secret is not 32 bytes");
  if (!password || password.length < 8) throw new Error("password must be at least 8 characters");
  const salt = randomBytes(32);
  const iv = randomBytes(16);
  const id = randomBytes(16);
  const derived = await scryptAsync(utf8(password), salt, SCRYPT);
  const key = await globalThis.crypto.subtle.importKey("raw", derived.slice(0, 16), "AES-CTR", false, [
    "encrypt",
  ]);
  const ciphertext = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      { name: "AES-CTR", counter: iv, length: 128 },
      key,
      secret,
    ),
  );
  const mac = keccak_256(concatBytes(derived.slice(16, 32), ciphertext));
  const eth = addressHex || ethAddressOf(secretHex);
  return JSON.stringify({
    version: 3,
    id: hex(id),
    address: eth.toLowerCase(),
    crypto: {
      ciphertext: hex(ciphertext),
      cipherparams: { iv: hex(iv) },
      cipher: "aes-128-ctr",
      kdf: "scrypt",
      kdfparams: { dklen: 32, n: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, salt: hex(salt) },
      mac: hex(mac),
    },
  });
}

/** Decrypt for round-trip tests and local verification; the Rust CLI is the real importer. */
export async function decryptKeystore(document, password) {
  const keystore = typeof document === "string" ? JSON.parse(document) : document;
  if (keystore?.version !== 3) throw new Error("unsupported keystore version");
  if (keystore.crypto?.cipher !== "aes-128-ctr" || keystore.crypto?.kdf !== "scrypt") {
    throw new Error("unsupported keystore cipher/kdf");
  }
  const params = keystore.crypto.kdfparams;
  const salt = unhex(params.salt);
  const iv = unhex(keystore.crypto.cipherparams.iv);
  const ciphertext = unhex(keystore.crypto.ciphertext);
  const derived = await scryptAsync(utf8(password), salt, {
    N: params.n,
    r: params.r,
    p: params.p,
    dkLen: params.dklen,
  });
  const mac = hex(keccak_256(concatBytes(derived.slice(16, 32), ciphertext)));
  if (mac !== String(keystore.crypto.mac).toLowerCase()) throw new Error("wrong password or corrupt keystore");
  const key = await globalThis.crypto.subtle.importKey("raw", derived.slice(0, 16), "AES-CTR", false, [
    "decrypt",
  ]);
  const secret = new Uint8Array(
    await globalThis.crypto.subtle.decrypt(
      { name: "AES-CTR", counter: iv, length: 128 },
      key,
      ciphertext,
    ),
  );
  return hex(secret);
}

function base58(bytes) {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) {
    out = BASE58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = BASE58[0] + out;
  }
  return out;
}

function unbase58(text) {
  let n = 0n;
  for (const ch of String(text)) {
    const value = BASE58.indexOf(ch);
    if (value < 0) throw new Error("not base58");
    n = n * 58n + BigInt(value);
  }
  const bytes = [];
  while (n > 0n) {
    bytes.unshift(Number(n % 256n));
    n /= 256n;
  }
  let zeros = 0;
  for (const ch of String(text)) {
    if (ch !== BASE58[0]) break;
    zeros++;
  }
  return new Uint8Array([...new Array(zeros).fill(0), ...bytes]);
}

function zbase32(data, bitLength) {
  let out = "";
  for (let p = 0; p < bitLength; p += 5) {
    let v = 0;
    for (let k = 0; k < 5; k++) {
      const i = p + k;
      v <<= 1;
      if (i < bitLength) v |= (data[i >> 3] >> (7 - (i % 8))) & 1;
    }
    out += ZBASE32[v];
  }
  return out;
}

/** Normalize a 20-byte Ethereum address (with or without 0x) to lowercase hex. */
export function normalizeEthAddress(value) {
  const text = String(value ?? "").trim().replace(/^0x/i, "").toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(text)) throw new Error("not a 20-byte Ethereum address");
  return text;
}

export function isEthAddress(value) {
  try {
    normalizeEthAddress(value);
    return true;
  } catch {
    return false;
  }
}

/** The REV address that controls an Ethereum account. */
export function revAddressOfEthAddress(ethAddress) {
  const eth = normalizeEthAddress(ethAddress);
  const payload = new Uint8Array([0, 0, 0, 0, ...keccak_256(unhex(eth))]);
  const checksum = blake2b(payload, { dkLen: 32 }).slice(0, 4);
  return base58(new Uint8Array([...payload, ...checksum]));
}

/** The REV address that controls this public key. */
export function revAddressOfPublicKey(publicKeyHex) {
  const pub = publicKeyBytes(publicKeyHex);
  return revAddressOfEthAddress(hex(keccak_256(pub.slice(1))).slice(-40));
}

export const revAddressOf = (secretHex) => revAddressOfPublicKey(publicKeyOf(secretHex));

/** Validate a REV address: base58, 24-byte payload, 4-byte blake2b checksum. */
export function isRevAddress(address) {
  const text = String(address ?? "");
  if (!/^1111[1-9A-HJ-NP-Za-km-z]{20,80}$/.test(text)) return false;
  try {
    const bytes = unbase58(text);
    if (bytes.length !== 40) return false;
    const payload = bytes.slice(0, 36);
    const checksum = bytes.slice(36);
    return hex(blake2b(payload, { dkLen: 32 }).slice(0, 4)) === hex(checksum);
  } catch {
    return false;
  }
}

/** The signed-registry slot this key owns. */
export function registryUriOfPublicKey(publicKeyHex) {
  return "rho:id:" + zbase32(blake2b(publicKeyBytes(publicKeyHex), { dkLen: 32 }), 256);
}

export const registryUriOf = (secretHex) => registryUriOfPublicKey(publicKeyOf(secretHex));

// EIP-1193 is used for identity only: an account, its derived REV address, a
// balance and the faucet. It never signs a deploy or the login challenge.
export function injectedProviderCandidates(root = globalThis) {
  const injected = root?.ethereum;
  if (!injected) return [];
  return Array.isArray(injected.providers) && injected.providers.length > 0
    ? injected.providers.slice()
    : [injected];
}

export function injectedProviderKind(provider) {
  if (!provider) return "injected";
  if (provider.isBraveWallet === true) return "brave";
  if (provider.isMetaMask === true) return "metamask";
  return "injected";
}

export function injectedProviderLabel(kind) {
  return kind === "brave" ? "Brave Wallet" : kind === "metamask" ? "MetaMask" : "Browser wallet";
}

export function detectInjectedProvider(root = globalThis) {
  const candidates = injectedProviderCandidates(root);
  const brave = candidates.find((provider) => provider?.isBraveWallet === true);
  const metamask = candidates.find(
    (provider) => provider?.isMetaMask === true && provider?.isBraveWallet !== true,
  );
  const provider = brave || metamask || candidates[0] || null;
  return provider ? { provider, kind: injectedProviderKind(provider) } : null;
}

export async function requestInjectedAccounts(provider) {
  if (!provider || typeof provider.request !== "function") {
    throw new Error("No browser wallet was detected.");
  }
  let accounts;
  try {
    accounts = await provider.request({ method: "eth_requestAccounts" });
  } catch (failure) {
    if (failure?.code === 4001) throw new Error("The wallet request was rejected.");
    throw new Error(failure?.message || "The wallet could not provide an account.");
  }
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw new Error("The wallet returned no account.");
  }
  return String(accounts[0]).toLowerCase();
}

export function watchInjectedProvider(provider, handlers = {}) {
  if (!provider || typeof provider.on !== "function") return () => {};
  const onAccounts = (accounts) => {
    if (typeof handlers.onAccountsChanged === "function") {
      handlers.onAccountsChanged(Array.isArray(accounts) ? accounts : []);
    }
  };
  const onChain = (chainId) => {
    if (typeof handlers.onChainChanged === "function") handlers.onChainChanged(chainId);
  };
  provider.on("accountsChanged", onAccounts);
  provider.on("chainChanged", onChain);
  return () => {
    if (typeof provider.removeListener === "function") {
      provider.removeListener("accountsChanged", onAccounts);
      provider.removeListener("chainChanged", onChain);
    }
  };
}

export function defaultFaucetSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const finish = () => {
      if (typeof signal?.removeEventListener === "function") {
        signal.removeEventListener("abort", onAbort);
      }
      resolve();
    };
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      resolve();
    };
    const timer = globalThis.setTimeout(finish, ms);
    if (typeof signal?.addEventListener === "function") {
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}

// One faucet click -> accepted -> wait for the balance. A deploy id is never
// proof of funding; only a balance above the starting balance is.
export async function runFaucetFlow({
  request,
  readBalance,
  baselineDrops = 0,
  pollMs = 3000,
  timeoutMs = 90000,
  signal,
  onState,
  now = () => Date.now(),
  sleep = defaultFaucetSleep,
}) {
  const emit = (state, detail = {}) => {
    if (typeof onState === "function") onState({ state, ...detail });
  };
  const started = now();
  emit("requesting");
  let accepted;
  try {
    accepted = await request(signal);
  } catch (failure) {
    if (signal?.aborted) {
      emit("cancelled");
      return { state: "cancelled" };
    }
    if (Number.isFinite(failure?.retryAfter)) {
      emit("rate_limited", { retryAfter: failure.retryAfter });
      return { state: "rate_limited", retryAfter: failure.retryAfter };
    }
    emit("refused", { error: failure?.message || "The faucet refused the request." });
    return { state: "refused", error: failure?.message || "" };
  }
  emit("accepted", { deployId: accepted?.deployId, amount: accepted?.amount });
  emit("waiting");
  for (;;) {
    if (signal?.aborted) {
      emit("cancelled");
      return { state: "cancelled" };
    }
    if (now() - started >= timeoutMs) {
      emit("timeout");
      return { state: "timeout" };
    }
    await sleep(pollMs, signal);
    if (signal?.aborted) {
      emit("cancelled");
      return { state: "cancelled" };
    }
    let value;
    try {
      value = await readBalance(signal);
    } catch {
      value = undefined;
    }
    const drops = Number(value?.balanceDrops ?? value);
    if (Number.isFinite(drops) && drops > Number(baselineDrops)) {
      emit("funded", { drops });
      return { state: "funded", drops };
    }
  }
}

/** Sign the server's login challenge. Compact 64-byte signature, hex encoded. */
export function signChallenge(secretHex, challenge) {
  const digest = sha256(utf8(challenge));
  const signature = secp256k1.sign(digest, unhex(secretHex), {
    prehash: false,
    format: "compact",
  });
  return hex(signature);
}

export function verifyChallenge(publicKeyHex, challenge, signatureHex) {
  const digest = sha256(utf8(challenge));
  const signature = unhex(signatureHex);
  if (signature.length !== 64) return false;
  return secp256k1.verify(signature, digest, publicKeyBytes(publicKeyHex), {
    prehash: false,
    format: "compact",
  });
}

function varint(value) {
  let v = BigInt(value);
  const out = [];
  do {
    let byte = Number(v & 0x7fn);
    v >>= 7n;
    if (v > 0n) byte |= 0x80;
    out.push(byte);
  } while (v > 0n);
  return out;
}

function fieldVarint(field, value) {
  if (Number(value) === 0) return [];
  return [...varint((field << 3) | 0), ...varint(value)];
}

function fieldString(field, value) {
  if (!value) return [];
  const bytes = utf8(value);
  return [...varint((field << 3) | 2), ...varint(bytes.length), ...bytes];
}

/** DeployDataProto: term=2, timestamp=3, phloPrice=7, phloLimit=8, validAfterBlockNumber=10, shardId=11. */
export function encodeDeployData(data) {
  return new Uint8Array([
    ...fieldString(2, data.term),
    ...fieldVarint(3, data.timestamp),
    ...fieldVarint(7, data.phloPrice),
    ...fieldVarint(8, data.phloLimit),
    ...fieldVarint(10, data.validAfterBlockNumber),
    ...fieldString(11, data.shardId),
  ]);
}

/** Sign a deploy exactly the way rnode verifies it: DER secp256k1 over blake2b256. */
export function signDeployData(data, secretHex) {
  const digest = blake2b256(encodeDeployData(data));
  const signature = secp256k1.sign(digest, unhex(secretHex), {
    prehash: false,
    format: "der",
  });
  return { deployer: publicKeyOf(secretHex), signature: hex(signature) };
}

export function verifyDeploy(publicKeyHex, data, signatureHex) {
  const digest = blake2b256(encodeDeployData(data));
  const signature = unhex(signatureHex);
  return secp256k1.verify(signature, digest, publicKeyBytes(publicKeyHex), {
    prehash: false,
    format: "der",
  });
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export const contentHash = (text) => `sha256:${sha256Hex(text)}`;

/** A Rholang deploy that writes a vault snapshot to the signer's registry slot. */
export function vaultDeployTerm(nonce, valueBase64) {
  return `new insertSigned(\`rho:registry:insertSigned:secp256k1\`), deployerId(\`rho:rchain:deployerId\`), ack in {
  insertSigned!((${Number(nonce)}, "${valueBase64}"), *deployerId, *ack) |
  for (@uri <- ack) { Nil }
}`;
}

/** The balance read term, wrapped so explore-deploy returns its value. */
export function balanceTerm(address) {
  return `new return, stdout(\`rho:io:stdout\`), zfa(\`rho:qucalc:zfa\`), grant(\`rho:qucalc:grant\`), verify(\`rho:qucalc:verify\`), fuse(\`rho:qucalc:fuse\`) in {
  new vault(\`rho:rchain:revVault\`), ret in {
    vault!("getBalance", "${address}", *ret) |
    for (@balance <- ret) { return!(balance) }
  }
}`;
}

/** The registry read term; rholo returns the stored `(nonce, value)` directly. */
export function registryReadTerm(uri) {
  return `new lookup(\`rho:registry:lookup\`), stored, return in {
  lookup!(\`${uri}\`, *stored) |
  for (@n, @v <- stored) { return!((n, v)) }
}`;
}
