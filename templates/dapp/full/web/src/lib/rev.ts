// Read-only rholo identity. rholo uses the same secp256k1 keys as Ethereum, and
// an Ethereum account maps directly to a REV address: 00000000 || keccak256(eth)
// || a 4-byte BLAKE2b-256 checksum, base58-encoded.
import { blake2b } from '@noble/hashes/blake2.js'
import { keccak_256 } from '@noble/hashes/sha3.js'

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

export function unhex(value: string): Uint8Array {
  const text = value.trim().replace(/^0x/i, '')
  if (!/^[0-9a-fA-F]*$/.test(text) || text.length % 2 !== 0) throw new Error('not base16')
  return new Uint8Array((text.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16)))
}

export function base58(bytes: Uint8Array): string {
  let value = 0n
  for (const byte of bytes) value = (value << 8n) | BigInt(byte)
  let out = ''
  while (value > 0n) {
    out = BASE58[Number(value % 58n)] + out
    value /= 58n
  }
  for (const byte of bytes) {
    if (byte !== 0) break
    out = BASE58[0] + out
  }
  return out
}

export function unbase58(text: string): Uint8Array {
  let value = 0n
  for (const char of text) {
    const index = BASE58.indexOf(char)
    if (index < 0) throw new Error('not base58')
    value = value * 58n + BigInt(index)
  }
  const bytes: number[] = []
  while (value > 0n) {
    bytes.unshift(Number(value % 256n))
    value /= 256n
  }
  let zeros = 0
  for (const char of text) {
    if (char !== BASE58[0]) break
    zeros += 1
  }
  return new Uint8Array([...new Array(zeros).fill(0), ...bytes])
}

export function normalizeEthAddress(value: string): string | null {
  const text = value.trim().replace(/^0x/i, '').toLowerCase()
  return /^[0-9a-f]{40}$/.test(text) ? text : null
}

export function isEthAddress(value: string): boolean {
  return normalizeEthAddress(value) !== null
}

/** The REV address that controls an Ethereum account. */
export function revAddressOfEthAddress(ethAddress: string): string {
  const eth = normalizeEthAddress(ethAddress)
  if (!eth) throw new Error('not a 20-byte Ethereum address')
  const payload = new Uint8Array([0, 0, 0, 0, ...keccak_256(unhex(eth))])
  const checksum = blake2b(payload, { dkLen: 32 }).slice(0, 4)
  return base58(new Uint8Array([...payload, ...checksum]))
}

export function isRevAddress(value: string): boolean {
  try {
    const bytes = unbase58(value)
    if (bytes.length !== 40) return false
    const payload = bytes.slice(0, 36)
    const checksum = bytes.slice(36)
    const expected = blake2b(payload, { dkLen: 32 }).slice(0, 4)
    return expected.every((byte, index) => byte === checksum[index])
  } catch {
    return false
  }
}

/** The read-only balance term the gateway and r-wallet use. */
export function balanceTerm(address: string): string {
  return `new return, stdout(\`rho:io:stdout\`), zfa(\`rho:qucalc:zfa\`), grant(\`rho:qucalc:grant\`), verify(\`rho:qucalc:verify\`), fuse(\`rho:qucalc:fuse\`) in {
  new vault(\`rho:rchain:revVault\`), ret in {
    vault!("getBalance", "${address}", *ret) |
    for (@balance <- ret) { return!(balance) }
  }
}`
}
