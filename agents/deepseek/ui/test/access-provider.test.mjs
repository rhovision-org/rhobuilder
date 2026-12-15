// Provider access transitions: keyed -> declared -> routable, plus the independent-wallet
// path and the declarations-failure recovery. The tests are bound to access/intent.json by
// their @access tags; the checker enforces the names.
import assert from 'node:assert/strict'
import test from 'node:test'

import { loadClient } from './harness.mjs'

const PROVIDER = {
  slug: 'deepseek',
  label: 'DeepSeek',
  ns: 'llm-deepseek',
  ref: 'DEEPSEEK_API_KEY',
  baseURL: 'https://api.deepseek.com',
  defaultModel: 'deepseek-chat',
  models: [{ id: 'deepseek-chat' }],
  path: ['llm', 'deepseek'],
}

function response(value, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => value }
}

function walletState(overrides = {}) {
  return response({
    schema: 'rhobuilder.wallet/v1',
    ok: true,
    configured: false,
    locked: true,
    address: '',
    balance: null,
    networks: [
      { name: 'devnet', status: 'local', deploy: 'allowed', faucet: false },
      { name: 'testnet', status: 'live', deploy: 'gated', faucet: true },
      { name: 'mainnet', status: 'unavailable', deploy: 'refused', faucet: false },
    ],
    incoming: false,
    tenant: {},
    ...overrides,
  })
}

function remote({ saved, mutations, credentials, groupsAfterSave = true }) {
  let catalogCalls = 0
  return {
    llm: {
      listProviders: async () => ({ ok: true, value: [] }),
    },
    credentials: {
      describe: async (refs) => ({
        ok: true,
        value: Object.fromEntries(
          refs.map((ref) => [
            ref,
            { configured: credentials.some(([savedRef]) => savedRef === ref) },
          ]),
        ),
      }),
      set: async (ref, key) => {
        credentials.push([ref, key])
        return { ok: true }
      },
    },
    session: {
      modelCatalog: async () => {
        catalogCalls += 1
        const groups =
          catalogCalls === 1 && !groupsAfterSave
            ? []
            : catalogCalls === 1
              ? []
              : [{ id: 'deepseek', provider: 'deepseek', models: [{ id: 'deepseek-chat' }] }]
        return { ok: true, value: { groups } }
      },
    },
    settings: {
      mutate: async (ns, ops) => {
        mutations.push({ ns, ops })
        saved.value = true
        return { ok: true, value: {} }
      },
    },
  }
}

function setupEnvironment({
  catalogOk = true,
  saved = { value: false },
  groupsAfterSave = true,
  browserCredentials = false,
  stored = {},
} = {}) {
  const mutations = []
  const credentials = []
  let catalogAttempts = 0
  let catalogFetches = 0
  const store = new Map(Object.entries(stored))
  const localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => {
      store.set(key, String(value))
    },
    removeItem: (key) => {
      store.delete(key)
    },
    clear: () => store.clear(),
  }
  const fetch = async (url) => {
    const text = String(url)
    if (text.includes('/rhobuilder/api/studio/providers')) {
      catalogAttempts += 1
      if (!catalogOk) return response({ error: 'declarations unavailable' }, 500)
      if (catalogAttempts === 1 && catalogOk === 'retry-once') {
        return response({ error: 'declarations unavailable' }, 500)
      }
      return response({ providers: [PROVIDER], browserCredentials })
    }
    if (text.includes('/rhobuilder/api/studio/catalog')) {
      catalogFetches += 1
      return response({ browserCredentials, providers: [PROVIDER] })
    }
    if (text.includes('/rhobuilder/api/wallet?')) {
      return saved.value
        ? walletState({
            configured: true,
            locked: false,
            address: '1111deploy',
            balance: { balanceDrops: 0, balanceRev: 0 },
          })
        : walletState()
    }
    return response({ ok: false, error: 'unexpected request' }, 404)
  }
  const client = loadClient({
    fetch,
    // Never fire the setup timeout; the probe resolves or rejects on its own microtask.
    globals: { setTimeout: () => 1, clearTimeout: () => {}, localStorage },
    ctx: {
      remote: remote({ saved, mutations, credentials, groupsAfterSave }),
    },
  })
  const setup = client.entries.find((entry) => entry.meta.id === 'rhobuilder-provider-setup')
  assert.ok(setup, 'the provider setup overlay must register')
  return {
    client,
    setup,
    mutations,
    credentials,
    saved,
    localStorage,
    catalogAttempts: () => catalogAttempts,
    catalogFetches: () => catalogFetches,
  }
}

function input(root, predicate) {
  return root.find((node) => node.type === 'input' && predicate(node.props ?? {}))
}

function dialog(root) {
  return root.find((node) => node.props?.role === 'dialog')
}

async function settle(root, rounds = 6) {
  for (let round = 0; round < rounds; round += 1) await root.act(async () => {})
}

// @access:T-PROV-1


test('setup gate saves a provider key and closes when both paths are ready', async () => {
  const env = setupEnvironment()
  const root = env.client.render(env.setup.component)
  await settle(root)
  assert.ok(dialog(root), 'setup must open while the provider is missing')

  const key = input(root, (props) => String(props.placeholder || '').includes('Paste the provider key'))
  assert.ok(key, 'the API key field must render')
  await root.act(async () => {
    key.props.onChange({ target: { value: 'sk-test-key' } })
  })
  const submit = root.button('Connect DeepSeek')
  assert.ok(submit, 'the provider save action must render')
  await root.act(async () => {
    submit.props.onClick()
  })

  assert.equal(env.mutations.length, 1, 'settings.mutate must run exactly once')
  assert.deepEqual(env.credentials, [['DEEPSEEK_API_KEY', 'sk-test-key']])
  assert.equal(Boolean(dialog(root)), false, 'setup must close once the provider and wallet are ready')
})

test('browser credential mode stores the provider key in localStorage', async () => {
  const env = setupEnvironment({ browserCredentials: true })
  const root = env.client.render(env.setup.component)
  await settle(root)
  assert.match(root.text(), /stays in this browser/i)
  const key = input(root, (props) => String(props.placeholder || '').includes('Paste the provider key'))
  assert.ok(key, 'the API key field must render')
  await root.act(async () => {
    key.props.onChange({ target: { value: 'sk-browser-key' } })
  })
  const submit = root.button('Connect DeepSeek')
  assert.ok(submit, 'the provider save action must render')
  await root.act(async () => {
    submit.props.onClick()
  })

  assert.deepEqual(env.credentials, [['DEEPSEEK_API_KEY', 'sk-browser-key']])
  const stored = JSON.parse(env.localStorage.getItem('rhobuilder.credentials') || '{}')
  assert.equal(stored.DEEPSEEK_API_KEY, 'sk-browser-key')
  assert.equal(env.catalogFetches(), 0, 'the provider catalog already carries the browser-storage flag')
})

test('browser credential mode hydrates stored keys into the host', async () => {
  const env = setupEnvironment({
    browserCredentials: true,
    stored: {
      'rhobuilder.credentials': JSON.stringify({ DEEPSEEK_API_KEY: 'sk-hydrated' }),
    },
  })
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.deepEqual(env.credentials, [['DEEPSEEK_API_KEY', 'sk-hydrated']])
  assert.equal(env.catalogFetches(), 1)
})

// @access:T-PROV-2


test('setup gate validates key characters and endpoint before mutating settings', async () => {
  const env = setupEnvironment()
  const root = env.client.render(env.setup.component)
  await settle(root)

  const key = input(root, (props) => String(props.placeholder || '').includes('Paste the provider key'))
  await root.act(async () => {
    key.props.onChange({ target: { value: '\u0007bad' } })
  })
  await root.act(async () => {
    root.button('Connect DeepSeek').props.onClick()
  })
  assert.equal(env.mutations.length, 0, 'an illegal key must not reach settings.mutate')
  assert.match(root.text(), /characters DSH cannot store/)

  await root.act(async () => {
    key.props.onChange({ target: { value: 'sk-valid' } })
  })
  await root.act(async () => {
    root.button('Change').props.onClick()
  })
  const endpoint = input(root, (props) => props.placeholder === 'https://api.example.com/v1')
  assert.ok(endpoint, 'the custom endpoint field must render after Change')
  await root.act(async () => {
    endpoint.props.onChange({ target: { value: 'ftp://example.com' } })
  })
  await root.act(async () => {
    root.button('Connect DeepSeek').props.onClick()
  })
  assert.equal(env.mutations.length, 0, 'an invalid endpoint must not reach settings.mutate')
  assert.match(root.text(), /Enter an http\(s\) endpoint/)
})

function composerClient(state) {
  const blocks = new Map()
  const directory = {
    store: { subscribe: () => () => {}, getSnapshot: () => state },
    load: async () => {},
    select: async () => {},
  }
  const client = loadClient({
    ctx: {
      modelDirectories: { directoryFor: () => directory },
      conversation: { blocks: { set: (id, value) => blocks.set(id, value) } },
    },
  })
  const gate = client.entries.find((entry) => entry.meta.id === 'rhobuilder-composer-gate')
  assert.ok(gate, 'the composer gate must register')
  return { client, gate, blocks }
}

// @access:T-PROV-3


test('a saved provider with a model catalog unblocks the composer', async () => {
  const state = { status: 'ready', routable: true, groups: [{ id: 'deepseek', models: [{ id: 'm' }] }] }
  const env = composerClient(state)
  const root = env.client.render(env.gate.component, { sessionId: 's1' })
  await settle(root)
  assert.equal(env.blocks.get('s1'), undefined, 'a routable model must leave the composer unblocked')
})

// @access:T-PROV-4


test('provider skip keeps the wallet path visible and readiness warning', async () => {
  const env = setupEnvironment()
  const root = env.client.render(env.setup.component)
  await settle(root)

  await root.act(async () => {
    root.button('Skip provider for now').props.onClick()
  })
  assert.ok(dialog(root), 'skipping the provider must leave setup open for the wallet')
  assert.ok(root.button('Create test wallet & get test REV'), 'the wallet path must stay visible')
  assert.match(root.text(), /Provider skipped/)
})

// @access:T-PROV-5


test('provider declarations failure renders retry and the wallet card', async () => {
  const env = setupEnvironment({ catalogOk: false })
  const root = env.client.render(env.setup.component)
  await settle(root)

  assert.ok(dialog(root), 'a declarations failure must still open setup')
  assert.ok(root.button('Retry provider declarations'), 'the failure must offer Retry')
  assert.ok(root.button('Create test wallet & get test REV'), 'the wallet path must still render')
  assert.match(root.text(), /Provider declarations could not load/)
})

// @access:T-PROV-6


test('provider retry re-probes and clears the error', async () => {
  const env = setupEnvironment({ catalogOk: 'retry-once' })
  const root = env.client.render(env.setup.component)
  await settle(root)
  assert.match(root.text(), /Provider declarations could not load/)

  await root.act(async () => {
    root.button('Retry provider declarations').props.onClick()
  })
  await settle(root)
  assert.doesNotMatch(root.text(), /Provider declarations could not load/)
  assert.equal(env.catalogAttempts(), 2, 'Retry must issue a second declarations fetch')
  assert.ok(root.button('Create test wallet & get test REV'), 'the wallet path must remain')
})

// @access:T-PROV-7


test('model catalog failure keeps the composer blocked with the catalog reason', async () => {
  const state = { status: 'ready', routable: false, groups: [] }
  const env = composerClient(state)
  const expected = env.client.internals.gateReason(state)
  const root = env.client.render(env.gate.component, { sessionId: 's1' })
  await settle(root)
  const block = env.blocks.get('s1')
  assert.ok(block, 'a non-routable catalog must set a composer block')
  assert.equal(block.reason, expected)
  assert.ok(expected, 'a non-routable catalog must produce a reason')
})
