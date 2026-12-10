// Black-box gateway fixtures: a local fake node/faucet, a spawned gateway with isolated
// state, and a request helper that always sends a public Host header. No live network.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as W from '../src/wallet-core.mjs'

export const GATEWAY_DIR = fileURLToPath(new URL('..', import.meta.url))

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

export async function startFakeNode(options = {}) {
  const state = {
    balance: 12_345_678,
    faucet: 'success',
    status: 'success',
    delayMs: 0,
    balanceFail: false,
    calls: [],
    faucetCalls: 0,
    ...options,
  }
  const reply = (res, code, value) => {
    res.writeHead(code, { 'content-type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length ? Buffer.concat(chunks).toString() : ''
    state.calls.push({ method: req.method, url: req.url, body })
    if (req.url.includes('/explore-deploy')) {
      if (state.delayMs) await new Promise((resolve) => setTimeout(resolve, state.delayMs))
      if (state.balanceFail) return reply(res, 500, { error: 'node down' })
      return reply(res, 200, { expr: [{ ExprInt: { data: state.balance } }] })
    }
    if (req.url.endsWith('/api/v1/faucet') && req.method === 'POST') {
      state.faucetCalls += 1
      if (state.faucet === 'rate') return reply(res, 429, { error: 'slow down' })
      if (state.faucet === 'fail') return reply(res, 500, { error: 'faucet empty' })
      return reply(res, 200, { deployId: 'd-1', amount: 30_000_000 })
    }
    if (req.url.includes('/api/v1/deploy-status/')) {
      if (state.status === 'error') {
        return reply(res, 200, { ProcessedWithError: { deployError: 'failed' } })
      }
      if (state.status === 'pending') return reply(res, 200, {})
      return reply(res, 200, { ProcessedWithSuccess: { block: { blockNumber: 7 } } })
    }
    if (req.url.includes('/api/v1/status')) return reply(res, 200, { degraded: 'normal' })
    return reply(res, 404, { error: 'not found' })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  return {
    url: `http://127.0.0.1:${port}`,
    state,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

export async function startGateway({ node, env = {}, tenants = null } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'rhobuilder-gw-'))
  const networksFile = join(directory, 'networks.json')
  writeFileSync(
    networksFile,
    JSON.stringify({
      testnet: {
        label: 'testnet',
        url: node.url,
        exploreUrl: node.url,
        shard: '/testnet',
        writable: true,
        faucet: { url: `${node.url}/api/v1/faucet`, amount: 30_000_000 },
      },
    }),
  )
  const stateDir = join(directory, 'state')
  mkdirSync(stateDir, { recursive: true })
  if (tenants) writeFileSync(join(stateDir, 'tenants.json'), JSON.stringify(tenants))
  const port = await freePort()
  const child = spawn(process.execPath, ['src/server.mjs'], {
    cwd: GATEWAY_DIR,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_HOST: 'public.test',
      TENANT_DOMAIN: 'tenant.test',
      NETWORKS_FILE: networksFile,
      STATE_DIR: stateDir,
      TENANT_ENV_DIR: join(directory, 'env'),
      TENANT_STATE_ROOT: join(directory, 'tenants'),
      SESSION_SECRET: 'a'.repeat(64),
      TRUSTED_PROXY: 'loopback',
      FAUCET_COOLDOWN_MS: '60000',
      FAUCET_IP_LIMIT: '100',
      BALANCE_IP_LIMIT: '100',
      BALANCE_CACHE_MS: '5000',
      EXPLORE_TIMEOUT_MS: '5000',
      FAUCET_STATUS_TIMEOUT_MS: '500',
      FAUCET_WAIT_MS: '100',
      FAUCET_POLL_MS: '20',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const logs = []
  child.stdout.on('data', (chunk) => logs.push(String(chunk)))
  child.stderr.on('data', (chunk) => logs.push(String(chunk)))
  const gateway = {
    port,
    child,
    logs,
    directory,
    async close() {
      if (child.exitCode !== null) return
      child.kill('SIGTERM')
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL')
          resolve()
        }, 2000)
        child.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    },
  }
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const res = await request(port, '/healthz')
      if (res.status === 200) return gateway
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  await gateway.close()
  throw new Error(`gateway did not become healthy: ${logs.join('')}`)
}

export function request(port, path, options = {}) {
  const { method = 'GET', body, headers = {}, host = 'public.test' } = options
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body)
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          host,
          ...(payload
            ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString()
          let json
          try {
            json = JSON.parse(text)
          } catch {
            json = undefined
          }
          resolve({ status: res.statusCode, headers: res.headers, body: text, json })
        })
      },
    )
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
}

export function newAccount() {
  const secret = W.generateKey()
  const publicKey = W.publicKeyOf(secret)
  return { secret, publicKey, address: W.revAddressOfPublicKey(publicKey) }
}

export function origin() {
  return { origin: 'http://public.test' }
}
