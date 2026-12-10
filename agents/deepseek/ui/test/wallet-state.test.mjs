// Stateful tests for the read-only EIP-1193 connection. The render-only tests cannot catch
// a watcher attached to the wrong provider or a listener that survives Disconnect.
import assert from 'node:assert/strict'
import test from 'node:test'

import { loadClient } from './harness.mjs'

const META = `0x${'11'.repeat(20)}`
const BRAVE = `0x${'22'.repeat(20)}`
const META_NEXT = `0x${'44'.repeat(20)}`

function provider({ kind, account }) {
  const listeners = new Map()
  return {
    isMetaMask: kind === 'metamask',
    isBraveWallet: kind === 'brave',
    request: async ({ method }) => (method === 'eth_requestAccounts' ? [account] : []),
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

function addressFor(eth) {
  if (eth === META) return '1111meta'
  if (eth === BRAVE) return '1111brave'
  if (eth === META_NEXT) return '1111meta-next'
  return `1111${String(eth).slice(-4)}`
}

function response(value) {
  return { ok: true, status: 200, json: async () => value }
}

function fetchFor() {
  return async (url, options = {}) => {
    const text = String(url)
    if (text.includes('/rhobuilder/api/wallet/connect')) {
      const { ethAddress } = JSON.parse(options.body)
      return response({
        ok: true,
        readOnly: true,
        ethAddress,
        address: addressFor(ethAddress),
      })
    }
    if (text.includes('/rhobuilder/api/wallet/balance')) {
      return response({ ok: true, balanceDrops: 0, balanceRev: 0 })
    }
    if (text.includes('/rhobuilder/api/wallet?')) {
      return response({
        schema: 'rhobuilder.wallet/v1',
        ok: true,
        configured: false,
        locked: true,
        address: '',
        networks: [
          { name: 'devnet', status: 'local', deploy: 'allowed', reason: '', faucet: false },
          { name: 'testnet', status: 'live', deploy: 'gated', reason: '', faucet: true },
          {
            name: 'mainnet',
            status: 'unavailable',
            deploy: 'refused',
            reason: 'no live rhovision rholo mainnet exists',
            faucet: false,
          },
        ],
        incoming: false,
        tenant: {},
      })
    }
    return response({ ok: false, error: 'unexpected request' })
  }
}

function codeText(root) {
  return root
    .findAll((node) => node.type === 'code')
    .map((node) => node.children)
    .flat()
    .join(' ')
}

test('the watcher follows the chosen provider and Disconnect is persistent', async () => {
  const metamask = provider({ kind: 'metamask', account: META })
  const brave = provider({ kind: 'brave', account: BRAVE })
  const client = loadClient({
    fetch: fetchFor(),
    ethereum: { providers: [metamask, brave] },
  })
  const root = client.render(client.internals.WalletCard, {
    ctx: {},
    initial: { configured: false, locked: true, networks: [], tenant: {} },
  })
  await root.act(async () => {})

  const connectMeta = root.button('Connect MetaMask')
  assert.ok(connectMeta, 'both injected wallets must get a button')
  assert.ok(root.button('Connect Brave Wallet'), 'the Brave choice must render too')
  await root.act(async () => {
    connectMeta.props.onClick()
  })
  assert.match(codeText(root), /1111meta/)
  assert.equal(metamask.listenerCount('accountsChanged'), 1)
  assert.equal(brave.listenerCount('accountsChanged'), 0)

  await root.act(async () => {
    brave.emit('accountsChanged', [BRAVE])
  })
  assert.match(codeText(root), /1111meta/)
  assert.doesNotMatch(codeText(root), /1111brave/)

  await root.act(async () => {
    metamask.emit('accountsChanged', [META_NEXT])
  })
  assert.match(codeText(root), /1111meta-next/)

  const disconnect = root.button('Disconnect')
  assert.ok(disconnect)
  await root.act(async () => {
    disconnect.props.onClick()
  })
  assert.equal(metamask.listenerCount('accountsChanged'), 0)
  assert.equal(brave.listenerCount('accountsChanged'), 0)
  assert.doesNotMatch(codeText(root), /1111/)

  await root.act(async () => {
    metamask.emit('accountsChanged', [META_NEXT])
    brave.emit('accountsChanged', [BRAVE])
  })
  assert.doesNotMatch(codeText(root), /1111/)
  assert.ok(root.button('Connect MetaMask'), 'Disconnect must not auto-reconnect')
})

test('skipping the provider keeps the wallet path; skipping both closes the dialog', async () => {
  const fetch = async (url) => {
    const text = String(url)
    if (text.includes('/studio/providers')) {
      return { ok: false, status: 500, json: async () => ({}) }
    }
    if (text.includes('/rhobuilder/api/wallet?')) {
      return response({
        schema: 'rhobuilder.wallet/v1',
        ok: true,
        configured: false,
        locked: true,
        address: '',
        networks: [{ name: 'testnet', status: 'live', deploy: 'gated', faucet: true }],
        incoming: false,
        tenant: {},
      })
    }
    return response({ ok: false })
  }
  const client = loadClient({ fetch })
  const setup = client.entries.find(
    (entry) => entry.meta.id === 'rhobuilder-provider-setup',
  )
  assert.ok(setup, 'the provider setup overlay must register')
  const root = client.render(setup.component)
  await root.act(async () => {})

  const dialogs = () => root.findAll((node) => node.props?.role === 'dialog')
  assert.equal(dialogs().length, 1, 'the provider failure must still open setup')
  assert.ok(root.button('Create test wallet & get test REV'), 'the wallet path must render')

  await root.act(async () => {
    root.button('Skip provider').props.onClick()
  })
  assert.equal(dialogs().length, 1, 'skipping the provider must keep setup open')
  assert.ok(
    root.button('Create test wallet & get test REV'),
    'skipping the provider must keep the wallet path',
  )

  await root.act(async () => {
    root.button('Skip wallet').props.onClick()
  })
  assert.equal(dialogs().length, 0, 'skipping both paths must close setup')
})
