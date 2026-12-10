// Real-CLI integration for the studio wallet routes. This is the test that would have
// caught the missing `--password-stdin` on export: the fake CLI in host.test.mjs only
// validates argv shape, so it cannot prove the real binary accepts the call.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { apply } from '../index.js'

const REAL = process.env.RHOBUILDER_REAL_CLI
  ? resolve(process.env.RHOBUILDER_REAL_CLI)
  : ''
const skip = REAL
  ? false
  : 'set RHOBUILDER_REAL_CLI to the built rhobuilder binary (make wallet-integration)'
const KNOWN_ETH = '041e1eec23d118f0c4ffc814d4f415ac3ef3dcff'
const KNOWN_REV = '11112VYAt8rUGNRRZX3eJdgagaAhtWTK8Js7F7X5iqddMVqyDTtYau'

function harness(command, workspace) {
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
    connection: { admit: () => ({ peer: {} }) },
  }
  apply(ctx, {
    command,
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
    hosted: false,
    publicUrl: '',
    accountUrl: '',
    idleMinutes: 0,
    wallet: { path: '', configured: false },
    modes: {},
  })
  return routes.find((route) => route.path === '/rhobuilder/api')
}

function response() {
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

function call(route, url, { method = 'GET', headers = {}, body = '' } = {}) {
  return new Promise((resolveCall) => {
    const res = response()
    res.done = () => resolveCall(res)
    const request = Readable.from(body ? [body] : [])
    request.url = url
    request.method = method
    request.headers = headers
    route.handler(request, res)
  })
}

function post(api, path, value) {
  return call(api, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  })
}

test('the real CLI backs connect, create, export, lock and import', { skip }, async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rhobuilder-real-wallet-'))
  const second = mkdtempSync(join(tmpdir(), 'rhobuilder-real-wallet-import-'))
  try {
    const api = harness(REAL, workspace)
    const connected = await post(api, '/rhobuilder/api/wallet/connect', {
      ethAddress: `0x${KNOWN_ETH}`,
    })
    assert.equal(connected.status, 200, connected.body)
    assert.equal(JSON.parse(connected.body).address, KNOWN_REV)

    const created = await post(api, '/rhobuilder/api/wallet/create', {
      password: 'correct horse',
    })
    assert.equal(created.status, 200, created.body)
    const createdValue = JSON.parse(created.body)
    assert.match(createdValue.address, /^1111/)

    const exported = await post(api, '/rhobuilder/api/wallet/export-keystore', {})
    assert.equal(exported.status, 200, exported.body)
    assert.equal(exported.headers['cache-control'], 'no-store')
    const exportedValue = JSON.parse(exported.body)
    const keystore = JSON.parse(exportedValue.document)
    assert.equal(keystore.version, 3)
    assert.equal(keystore.crypto.cipher, 'aes-128-ctr')
    assert.doesNotMatch(exported.body, /correct horse/)

    await post(api, '/rhobuilder/api/wallet/lock', {})
    const locked = await post(api, '/rhobuilder/api/wallet/export-keystore', {})
    assert.equal(locked.status, 409)

    const unlocked = await post(api, '/rhobuilder/api/wallet/unlock', {
      password: 'correct horse',
    })
    assert.equal(unlocked.status, 200, unlocked.body)
    const again = await post(api, '/rhobuilder/api/wallet/export-keystore', {})
    assert.equal(again.status, 200)

    const secondApi = harness(REAL, second)
    const imported = await post(secondApi, '/rhobuilder/api/wallet/import', {
      password: 'correct horse',
      keystore,
    })
    assert.equal(imported.status, 200, imported.body)
    assert.equal(JSON.parse(imported.body).address, createdValue.address)
  } finally {
    rmSync(workspace, { recursive: true, force: true })
    rmSync(second, { recursive: true, force: true })
  }
})
