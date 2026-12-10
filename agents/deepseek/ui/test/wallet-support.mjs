// Shared fixtures for the stateful wallet transition suites. No production code is loaded
// here; the harness supplies the real client.
import assert from 'node:assert/strict'

import { loadClient } from './harness.mjs'

export const META = `0x${'11'.repeat(20)}`
export const META_NEXT = `0x${'44'.repeat(20)}`

export const NETWORKS = [
  { name: 'devnet', status: 'local', deploy: 'allowed', reason: '', faucet: false },
  { name: 'testnet', status: 'live', deploy: 'gated', reason: '', faucet: true },
  {
    name: 'mainnet',
    status: 'unavailable',
    deploy: 'refused',
    reason: 'no live rhovision rholo mainnet exists',
    faucet: false,
  },
]

export function response(value, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => value,
    clone() {
      return { json: async () => value }
    },
  }
}

export function wallet(overrides = {}) {
  return {
    configured: false,
    locked: true,
    address: '',
    networks: NETWORKS,
    balance: null,
    incoming: false,
    tenant: {},
    ...overrides,
  }
}

export function walletResponse(overrides = {}) {
  return response({ schema: 'rhobuilder.wallet/v1', ok: true, ...wallet(overrides) })
}

export function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

export function provider({ kind = 'metamask', account = META } = {}) {
  const methods = []
  const listeners = new Map()
  return {
    isMetaMask: kind === 'metamask',
    isBraveWallet: kind === 'brave',
    methods,
    request: async (args) => {
      methods.push(args.method)
      return args.method === 'eth_requestAccounts' ? [account] : []
    },
    on(event, listener) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener])
    },
    removeListener(event, listener) {
      listeners.set(
        event,
        (listeners.get(event) ?? []).filter((item) => item !== listener),
      )
    },
    emit(event, value) {
      for (const listener of listeners.get(event) ?? []) listener(value)
    },
    listenerCount(event) {
      return (listeners.get(event) ?? []).length
    },
  }
}

export function router(handler) {
  const calls = []
  const fetch = async (url, options = {}) => {
    const entry = {
      url: String(url),
      method: options.method || 'GET',
      body: options.body ? JSON.parse(options.body) : undefined,
      signal: options.signal,
    }
    calls.push(entry)
    return handler(entry, calls)
  }
  fetch.calls = calls
  return fetch
}

export function walletClient({ fetch, ethereum, document, globals = {} } = {}) {
  return loadClient({
    fetch,
    ethereum,
    document,
    globals: {
      // WalletCard's faucet flow polls with the default sleep. Run it on a microtask so
      // the state machine advances inside act(); WalletCard does not use withTimeout.
      setTimeout: (fn) => {
        queueMicrotask(fn)
        return 1
      },
      clearTimeout: () => {},
      ...globals,
    },
  })
}

export function renderWallet(client, initial = {}) {
  return client.render(client.internals.WalletCard, {
    ctx: {},
    initial: wallet(initial),
  })
}

export function field(root, label) {
  return root.find((node) => node.props?.['aria-label'] === label)
}

export function networkSelect(root) {
  return root.find(
    (node) => node.type === 'select' && node.props?.['aria-label'] === 'rholo network',
  )
}

export async function settle(root, rounds = 6) {
  for (let round = 0; round < rounds; round += 1) await root.act(async () => {})
}

export function callIndices(calls, path, method) {
  return calls
    .map((call, index) => ({ call, index }))
    .filter(({ call }) => call.url.includes(path) && (!method || call.method === method))
    .map(({ index }) => index)
}

export function savePicker() {
  const writes = []
  return {
    writes,
    picker: async () => ({
      createWritable: async () => ({
        write: async (text) => {
          writes.push(text)
        },
        close: async () => {},
      }),
    }),
  }
}

export function cancelPicker() {
  return async () => {
    const error = new Error('cancelled')
    error.name = 'AbortError'
    throw error
  }
}

export function assertNoSecret(calls, forbidden = ['password', 'privateKey', 'keystore']) {
  for (const call of calls) {
    if (!call.body) continue
    for (const key of forbidden) {
      assert.equal(key in call.body, false, `request body leaked ${key}: ${call.url}`)
    }
  }
}
