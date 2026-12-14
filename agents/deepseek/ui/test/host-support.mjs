// Shared host harness for the wallet transition suites: a fake CLI that records argv,
// delays, emits secret fields and answers chain probes, plus the route runner.
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'

import { apply } from '../index.js'

const FAKE_CLI = `#!/usr/bin/env node
let input = ''
process.stdin.on('data', (chunk) => { input += chunk })
process.stdin.on('end', () => {
  const parts = process.argv.slice(2)
  try {
    require('node:fs').appendFileSync(
      require('node:path').join(__dirname, 'argv.log'),
      parts.join(' ') + '\\n',
    )
  } catch {}
  const out = (value, code = 0) => {
    process.stdout.write(JSON.stringify(value))
    process.exit(code)
  }
  const usage = (message) =>
    out({ schema: 'rhobuilder.error/v1', ok: false, error: { type: 'Usage', message, hint: 'fix the argv' } }, 2)
  const walletAt = parts.indexOf('wallet')
  if (walletAt >= 0) {
    const action = parts[walletAt + 1]
    if (action === 'export-keystore' && (!parts.includes('--password-stdin') || input.trim() === '')) {
      usage('wallet export-keystore needs --password-stdin')
    }
    const netAt = parts.indexOf('--network')
    const network = netAt >= 0 ? parts[netAt + 1] : ''
    if (
      action === 'fund' &&
      parts.includes('--execute') &&
      !parts.includes('--plan') &&
      network !== 'devnet' &&
      !parts.includes('--allow-live')
    ) {
      usage('wallet fund --execute needs --allow-live')
    }
    const value = {
      schema: 'rhobuilder.wallet-' + action + '/v1',
      ok: true,
      path: 'wallet.json',
      address: '1111test',
      ethAddress: 'eth-test',
    }
    if (action === 'status') value.configured = true
    if (action === 'address') value.address = '1111derived'
    if (action === 'balance') {
      value.address = '1111test'
      value.balanceDrops = 123
      value.balanceRev = 0.00000123
    }
    if (action === 'unlock' && input.includes('wrong-password')) {
      out({ schema: 'rhobuilder.error/v1', ok: false, error: { type: 'WrongPassword', message: 'bad password', hint: 'Use the wallet password.' } }, 1)
    }
    if (action === 'fund') {
      if (parts.includes('--plan')) {
        value.confirmation = 'faucet-token'
      } else {
        value.amount = 30000000
        value.deployId = 'faucet-deploy'
        value.faucet = { deployId: 'faucet-deploy', amount: 30000000 }
      }
    }
    if (action === 'export-keystore') {
      value.document = '{"version":3,"address":"eth-test","crypto":{"cipher":"aes-128-ctr"}}'
    }
    if (input.includes('sanitize-leak')) {
      value.password = 'leaked-password'
      value.privateKey = 'leaked-private-key'
      value.keystore = 'leaked-keystore'
    }
    if (action === 'fund' && parts.includes('--execute') && input.includes('slow')) {
      setTimeout(() => out(value), 250)
      return
    }
    out(value)
  }
  if (parts.includes('chain') && parts.includes('probe')) {
    const at = parts.indexOf('--network')
    const network = at >= 0 ? parts[at + 1] : 'devnet'
    out({ schema: 'rhobuilder.chain-probe/v1', ok: true, network, status: { ok: true } })
  }
  if (parts.includes('deploy') && parts.includes('plan')) {
    out({ schema: 'rhobuilder.deploy-plan/v1', ok: true, planDigest: 'plan-digest', confirmation: 'deploy-token', app: 'test-app' })
  }
  if (parts.includes('deploy') && parts.includes('execute')) {
    out({ schema: 'rhobuilder.deploy-execute/v1', ok: true, status: 'executed', app: 'test-app' })
  }
  out({ schema: 'rhobuilder.design-check/v1', ok: true, verdict: 'pass', app: { slug: 'bookable-service' }, validation: { ok: true }, reuse: { ok: true, verdict: 'pass' }, owed: [], writes: false })
})
`

export function fakeCli() {
  const directory = mkdtempSync(join(tmpdir(), 'rhobuilder-ui-wallet-'))
  const path = join(directory, 'rhobuilder')
  writeFileSync(path, FAKE_CLI, { mode: 0o755 })
  chmodSync(path, 0o755)
  return path
}

export function harness({
  admit = () => ({ peer: {} }),
  workspace = process.cwd(),
  command,
  wallet = { path: '', configured: false },
  environment,
  publicUrl = '',
  publicAccount = '',
  signIn = '',
  hosted = false,
  accountUrl = '',
  idleMinutes = 0,
} = {}) {
  const routes = []
  const ctx = {
    webServer: {
      tapIndex() {
        return () => {}
      },
      register(route) {
        routes.push(route)
        return () => {}
      },
    },
    connection: { admit },
  }
  apply(ctx, {
    command: command ?? fakeCli(),
    args: [],
    cwd: process.cwd(),
    registry: new URL('../../../../registry', import.meta.url).pathname,
    workspace,
    providers: [],
    skills: [],
    families: {},
    skillProfiles: {},
    defaults: {},
    dshHome: '',
    credentialStore: '',
    storedKeyRefs: [],
    legacyKeyHome: '',
    hosted,
    environment: environment || (hosted ? 'private-hosted' : 'local'),
    ...(publicAccount ? { publicAccount } : {}),
    ...(signIn ? { signIn } : {}),
    publicUrl,
    accountUrl,
    idleMinutes,
    wallet,
    modes: {},
  })
  return { routes, ctx }
}

export function response() {
  return {
    status: 0,
    headers: {},
    body: '',
    writeHead(status, headers) {
      this.status = status
      this.headers = headers ?? {}
    },
    end(body) {
      this.body = body ?? ''
      this.done?.()
    },
  }
}

export function call(route, url, { method = 'GET', headers = {}, body = '' } = {}) {
  return new Promise((resolve) => {
    const res = response()
    res.done = () => resolve(res)
    const request = Readable.from(body ? [body] : [])
    request.url = url
    request.method = method
    request.headers = headers
    route.handler(request, res)
  })
}

export function post(api, path, value) {
  return call(api, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof value === 'string' ? value : JSON.stringify(value),
  })
}

export function designApi(options = {}) {
  const command = options.command ?? fakeCli()
  const { routes } = harness({ ...options, command })
  return {
    api: routes.find((route) => route.path === '/rhobuilder/api'),
    workspace: options.workspace,
    command,
  }
}

export function argvLog(command) {
  try {
    return readFileSync(join(dirname(command), 'argv.log'), 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
  } catch {
    return []
  }
}
