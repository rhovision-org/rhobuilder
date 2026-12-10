// The two access paths are independent. These tests pin the decision table: a missing or
// locked wallet never blocks chat, a provider failure never hides the wallet, each skip
// leaves the other path visible, and "full access" needs both capabilities.
import assert from 'node:assert/strict'
import test from 'node:test'

import { loadClient } from './harness.mjs'

const { internals } = loadClient({})
const { setupNeeds, gateReason } = internals

const ROUTABLE = { status: 'ready', routable: true, groups: [{ id: 'deepseek', models: [{ id: 'm' }] }] }
const WALLET_READY = { configured: true, locked: false, address: '1111deploy' }
const WALLET_LOCKED = { configured: true, locked: true, address: '1111deploy' }

function needs(overrides = {}) {
  return setupNeeds({
    probeReady: true,
    providersCount: 1,
    gatewayConfigured: false,
    modelsOk: true,
    modelGroups: 1,
    catalogError: false,
    wallet: WALLET_READY,
    ...overrides,
  })
}

// @access:I-IND-1


test('a missing wallet never blocks the composer', () => {
  assert.equal(gateReason(ROUTABLE), undefined, 'chat is gated only on the model route')
  assert.equal(needs({ wallet: null }).complete, false, 'the wallet still counts for full access')
})

// @access:I-IND-2


test('a locked wallet does not open setup and does not block chat', () => {
  const state = needs({ wallet: WALLET_LOCKED })
  assert.equal(state.open, false, 'a configured locked wallet is not first run')
  assert.equal(state.walletLocked, true)
  assert.equal(gateReason(ROUTABLE), undefined, 'a locked wallet never blocks chat')
})

// @access:I-IND-3


test('provider failure keeps the wallet section', () => {
  const state = needs({ providersCount: 0, modelsOk: false, modelGroups: 0, catalogError: true, wallet: null })
  assert.equal(state.providerNeeded, true)
  assert.equal(state.walletMissing, true)
  assert.deepEqual(Array.from(state.sections), ['provider', 'wallet'])
})

// @access:I-IND-4


test('wallet failure keeps the provider section', () => {
  const state = needs({ modelsOk: false, modelGroups: 0, catalogError: true, wallet: null })
  assert.equal(state.walletMissing, true)
  assert.ok(state.sections.includes('provider'), 'the provider section must remain visible')
  assert.ok(state.sections.includes('wallet'), 'the wallet failure must not hide the wallet')
})

// @access:I-IND-5


test('skipping either path leaves the other visible', () => {
  const providerSkipped = needs({ modelsOk: false, modelGroups: 0, wallet: null, dismissed: true })
  assert.equal(providerSkipped.open, true)
  assert.deepEqual(Array.from(providerSkipped.sections), ['wallet'])

  const walletSkipped = needs({ modelsOk: false, modelGroups: 0, wallet: null, walletDismissed: true })
  assert.equal(walletSkipped.open, true)
  assert.deepEqual(Array.from(walletSkipped.sections), ['provider'])
})

// @access:I-IND-6


test('full access requires a routable provider and a deployable wallet', () => {
  const providerOnly = needs({ wallet: null })
  assert.equal(providerOnly.complete, false, 'a wallet is required for full access')

  const walletOnly = needs({ modelsOk: false, modelGroups: 0 })
  assert.equal(walletOnly.complete, false, 'a routable provider is required for full access')

  assert.equal(needs().complete, true, 'both capabilities complete full access')

  const injectedOnly = needs({ wallet: { address: '1111injected' } })
  assert.equal(injectedOnly.complete, false, 'a read-only injected wallet is not deployable')
})
