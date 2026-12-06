import assert from 'node:assert/strict'
import test from 'node:test'

import { loadClient } from './harness.mjs'

const jsonResponse = (value, { ok = true, status = 200 } = {}) => ({
  ok,
  status,
  json: async () => value,
})

test('a mode notice follows the selected mode, not the launcher default', () => {
  const client = loadClient()
  const value = {
    modes: {
      sysdev: { label: 'Rholo SysDev', warnings: [{ name: 'lean' }], missing: ['lean'] },
      'end-to-end': { label: 'End-to-end', warnings: [], missing: [] },
    },
    modeNotice: 'End-to-end selected.',
  }
  assert.match(
    client.internals.modeNoticeFor(value, 'sysdev'),
    /Rholo SysDev selected\. Warnings: lean/,
  )
  assert.equal(client.internals.modeNoticeFor(value, ''), 'End-to-end selected.')
  assert.equal(client.internals.modeNoticeFor(value, 'end-to-end'), 'End-to-end selected.')
})

test('readiness status uses the selected mode for warnings', () => {
  const client = loadClient()
  const status = client.internals.readinessStatus(
    {
      value: {
        ok: false,
        status: 'mode_unavailable',
        setupRequired: [],
        checks: [{ name: 'lean', status: 'setup' }],
        modes: { sysdev: { label: 'Rholo SysDev', warnings: [{ name: 'lean' }] } },
        modeNotice: 'End-to-end selected.',
      },
    },
    'sysdev',
  )
  assert.match(status.detail, /Rholo SysDev selected/)
  assert.doesNotMatch(status.detail, /End-to-end selected/)
})

test('the More-menu row names a degraded mode warning', () => {
  const client = loadClient()
  const rows = client.internals.sidebarMenuRows({
    readiness: {
      value: {
        ok: true,
        status: 'ok',
        checks: [{ name: 'node', status: 'ok' }],
        setupRequired: [],
        modes: {},
      },
    },
    catalog: {
      value: {
        lastMode: 'sysdev',
        modes: {
          sysdev: { label: 'Rholo SysDev', degraded: true, missing: ['lean'], warnings: [] },
        },
      },
    },
    summary: { value: { networks: {} } },
  })
  const session = rows.find((row) => row.key === 'session')
  assert.equal(session.suffix, 'Rholo SysDev · warnings')
})

test('only the readiness path is force-refreshed', async () => {
  const paths = []
  const client = loadClient({
    fetch: async (path) => {
      paths.push(path)
      return jsonResponse({})
    },
  })
  await client.internals.sidebarRefresh(true)
  const readiness = paths.find((path) => path.includes('/readiness'))
  const catalog = paths.find((path) => path.includes('/studio/catalog'))
  const summary = paths.find((path) => path.includes('/summary'))
  assert.match(readiness, /[?&]refresh=1$/)
  assert.doesNotMatch(catalog, /refresh=1/)
  assert.doesNotMatch(summary, /refresh=1/)
})

test('provider retry preserves the current selection when it is still listed', () => {
  const client = loadClient()
  const list = [
    { slug: 'deepseek', baseURL: 'https://a' },
    { slug: 'openai', baseURL: 'https://b' },
  ]
  assert.equal(client.internals.providerChoice(list, '', 'openai').slug, 'openai')
  assert.equal(client.internals.providerChoice(list, 'deepseek', 'openai').slug, 'deepseek')
  assert.equal(client.internals.providerChoice([], '', 'openai'), null)
})

test('session tokens are pruned to the current session list', () => {
  const client = loadClient()
  const map = new Map([
    ['keep', 'a'],
    ['drop', 'b'],
  ])
  assert.equal(client.internals.pruneSessionTokens(['keep'], map), 1)
  assert.deepEqual([...map.keys()], ['keep'])
  assert.equal(client.internals.pruneSessionTokens(['new'], map), 1)
  assert.equal(map.size, 0)
})

test('studio tokens are random and path-safe', () => {
  const client = loadClient()
  const first = client.internals.studioToken()
  const second = client.internals.studioToken()
  assert.match(first, /^[a-z0-9]{16,64}$/)
  assert.match(second, /^[a-z0-9]{16,64}$/)
  assert.notEqual(first, second)
})

test('a wallet failure carries the CLI remedy hint', () => {
  const client = loadClient()
  const error = client.internals.walletError(
    { error: 'bad password', hint: 'Use the wallet password you chose.' },
    'fallback',
  )
  assert.equal(
    client.internals.failureText(error, 'fallback'),
    'bad password Use the wallet password you chose.',
  )
})

test('a catalog load failure is named in the composer block reason', () => {
  const client = loadClient()
  assert.match(
    client.internals.gateReason({ status: 'idle' }, { loadError: 'gateway down' }),
    /could not load: gateway down/,
  )
})

test('the quota notice says when billing links could not load', async () => {
  const client = loadClient({
    fetch: async () => jsonResponse({}, { ok: false, status: 500 }),
  })
  const root = client.render(client.internals.QuotaNotice, {
    matched: { code: 'QUOTA', message: 'Request quota exhausted' },
  })
  await root.act(async () => {})
  assert.match(root.text(), /Billing links unavailable; connect or replace key/)
})
