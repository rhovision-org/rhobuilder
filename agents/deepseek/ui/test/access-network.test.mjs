// Network transitions: devnet local funding, testnet address-only reads/faucet, and the
// network-change reset boundary. Bound to access/intent.json by the @access tags.
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  META,
  networkSelect,
  provider,
  renderWallet,
  response,
  router,
  settle,
  walletClient,
  walletResponse,
} from './wallet-support.mjs'

function networkRouter({ configured = false, unlocked = false, deferredFund = false } = {}) {
  const state = { funded: false, deferred: null }
  if (deferredFund) {
    state.deferred = { promise: null, resolve: null }
    state.deferred.promise = new Promise((resolve) => {
      state.deferred.resolve = resolve
    })
  }
  const fetch = router((call) => {
    const { url, body } = call
    if (url.includes('/wallet/connect')) {
      return response({ ok: true, readOnly: true, ethAddress: body.ethAddress, address: '1111meta' })
    }
    if (url.includes('/wallet/balance')) {
      return response({
        ok: true,
        balanceDrops: state.funded ? 30000000 : 0,
        balanceRev: state.funded ? 0.3 : 0,
      })
    }
    if (url.includes('/wallet/fund-address')) {
      if (deferredFund) return state.deferred.promise
      state.funded = true
      return response({ ok: true, deployId: 'd-1', amount: 30000000 })
    }
    if (url.includes('/wallet?')) {
      return walletResponse({
        configured,
        locked: !unlocked,
        address: configured ? '1111test' : '',
        balance: { balanceDrops: state.funded ? 30000000 : 0, balanceRev: state.funded ? 0.3 : 0 },
      })
    }
    return response({ ok: false, error: 'unexpected request' }, 404)
  })
  return { fetch, state, calls: fetch.calls }
}

// @access:N-DEV-1


test('devnet allows local funding and deploy and exposes no public faucet', async () => {
  const env = networkRouter({ configured: true, unlocked: true })
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client, {
    configured: true,
    locked: false,
    address: '1111test',
    balance: { balanceDrops: 0, balanceRev: 0 },
  })
  await settle(root)
  await root.act(async () => {
    networkSelect(root).props.onChange({ target: { value: 'devnet' } })
  })
  await settle(root)

  assert.ok(root.button('Fund from devnet validator'), 'devnet funding uses the validator')
  assert.match(root.text(), /10 REV from the local validator/)
  assert.equal(root.button('Request testnet faucet'), null, 'devnet has no public faucet')
  assert.ok(root.button('Plan deploy'), 'devnet deploys are allowed')
})

// @access:N-TEST-1


test('testnet reads balance and requests the faucet for an address without a wallet', async () => {
  const env = networkRouter()
  const metamask = provider({ kind: 'metamask', account: META })
  const client = walletClient({ fetch: env.fetch, ethereum: metamask })
  const root = renderWallet(client)
  await settle(root)
  await root.act(async () => {
    root.button('Connect MetaMask').props.onClick()
  })
  await settle(root)

  const balance = env.calls.find((call) => call.url.includes('/wallet/balance'))
  assert.ok(balance, 'a connected address must be read by address')
  assert.match(balance.url, /address=1111meta/)
  assert.equal(balance.method, 'GET')

  await root.act(async () => {
    root.button('Request testnet faucet').props.onClick()
  })
  await settle(root)
  const fund = env.calls.find((call) => call.url.includes('/wallet/fund-address'))
  assert.ok(fund, 'the connected address must use the address-only faucet')
  assert.deepEqual(fund.body, { network: 'testnet', address: '1111meta', confirm: true })
  assert.equal('password' in fund.body, false, 'an address faucet needs no wallet key')
})

// @access:N-SWITCH-1


test('a network change aborts in-flight work and clears derived state', async () => {
  const env = networkRouter({ deferredFund: true })
  const metamask = provider({ kind: 'metamask', account: META })
  const client = walletClient({ fetch: env.fetch, ethereum: metamask })
  const root = renderWallet(client)
  await settle(root)
  await root.act(async () => {
    root.button('Connect MetaMask').props.onClick()
  })
  await settle(root)
  await root.act(async () => {
    root.button('Request testnet faucet').props.onClick()
  })
  await settle(root)
  const fund = env.calls.find((call) => call.url.includes('/wallet/fund-address'))
  assert.ok(fund.signal, 'the faucet carries an abort signal')

  await root.act(async () => {
    networkSelect(root).props.onChange({ target: { value: 'devnet' } })
  })
  await settle(root)
  assert.equal(fund.signal.aborted, true, 'the network change must abort the in-flight faucet')
  assert.doesNotMatch(root.text(), /Waiting for the balance/)
  assert.equal(networkSelect(root).props.value, 'devnet')
  env.state.deferred.resolve(response({ ok: true, deployId: 'd-late' }))
  await settle(root)
})
