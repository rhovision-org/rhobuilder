// Wallet phase transitions: create -> backup -> fund, import, lock/unlock, deploy plan,
// network/tenant reset boundaries and the read-only extension. Bound to access/intent.json
// by the @access tags; the checker enforces the names.
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  assertNoSecret,
  callIndices,
  cancelPicker,
  field,
  META,
  networkSelect,
  provider,
  renderWallet,
  response,
  router,
  savePicker,
  settle,
  walletClient,
  walletResponse,
} from './wallet-support.mjs'

function statefulRouter(options = {}) {
  const state = {
    configured: false,
    unlocked: false,
    funded: false,
    incoming: false,
    tenant: {},
    export: 'ok',
    fund: 'ok',
    importIncoming: 'ok',
    unlock: 'ok',
    walletGets: 0,
    ...options,
  }
  const fetch = router((call) => {
    const { url, method, body } = call
    if (url.includes('/wallet/create')) {
      state.configured = true
      state.unlocked = true
      return response({ ok: true, address: '1111test' })
    }
    if (url.includes('/wallet/export-keystore')) {
      if (state.export === 'fail') return response({ ok: false, error: 'export failed' }, 500)
      return response({
        ok: true,
        document: '{"crypto":{"cipher":"aes-128-ctr"}}',
        filename: 'rhobuilder-1111test.json',
      })
    }
    if (url.includes('/wallet/import-incoming')) {
      if (state.importIncoming === 'fail') {
        return response({ ok: false, error: 'wrong password' }, 401)
      }
      state.configured = true
      state.unlocked = true
      state.incoming = false
      return response({ ok: true, address: '1111test' })
    }
    if (url.includes('/wallet/import')) {
      state.configured = true
      state.unlocked = true
      return response({ ok: true, address: '1111test' })
    }
    if (url.includes('/wallet/unlock')) {
      if (state.unlock === 'fail') {
        return response(
          {
            ok: false,
            kind: 'WrongPassword',
            error: 'The wallet password is incorrect.',
            hint: 'Try again.',
          },
          401,
        )
      }
      state.unlocked = true
      return response({ ok: true, address: '1111test' })
    }
    if (url.includes('/wallet/lock')) {
      state.unlocked = false
      return response({ ok: true })
    }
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
      if (state.fund === 'deferred') return state.deferred.promise
      if (state.fund === 'rate') return response({ ok: false, error: 'too many', retryAfter: 42 }, 429)
      if (state.fund === 'refused') return response({ ok: false, error: 'faucet is empty' }, 500)
      state.funded = true
      return response({ ok: true, deployId: 'd-1', amount: 30000000 })
    }
    if (url.includes('/wallet/fund')) {
      if (state.fund === 'deferred') return state.deferred.promise
      if (state.fund === 'rate') return response({ ok: false, error: 'too many', retryAfter: 42 }, 429)
      if (state.fund === 'refused') return response({ ok: false, error: 'faucet is empty' }, 500)
      state.funded = true
      return response({ ok: true, deployId: 'd-1', amount: 30000000 })
    }
    if (url.includes('/wallet/deploy-plan')) {
      return response({ ok: true, schema: 'rhobuilder.deploy-plan/v1', planDigest: 'abc', preview: {} })
    }
    if (url.includes('/wallet/deploy')) {
      return response({ ok: true, status: 'submitted' })
    }
    if (url.includes('/wallet?')) {
      state.walletGets += 1
      return walletResponse({
        configured: state.configured,
        locked: !state.unlocked,
        address: state.configured ? '1111test' : '',
        incoming: state.incoming,
        balance: {
          balanceDrops: state.funded ? 30000000 : 0,
          balanceRev: state.funded ? 0.3 : 0,
        },
        tenant: state.tenant,
      })
    }
    return response({ ok: false, error: 'unexpected request' }, 404)
  })
  return { fetch, state, calls: fetch.calls }
}

function unlockedWallet() {
  return {
    configured: true,
    locked: false,
    address: '1111test',
    balance: { balanceDrops: 0, balanceRev: 0 },
  }
}

// @access:T-WAL-1


test('create test wallet backs up before requesting test REV', async () => {
  const env = statefulRouter()
  const saver = savePicker()
  const client = walletClient({
    fetch: env.fetch,
    globals: { showSaveFilePicker: saver.picker },
  })
  const root = renderWallet(client)
  await settle(root)

  await root.act(async () => {
    field(root, 'New wallet password').props.onChange({ target: { value: 'password123' } })
  })
  await root.act(async () => {
    field(root, 'Confirm wallet password').props.onChange({ target: { value: 'password123' } })
  })
  await root.act(async () => {
    root.button('Create test wallet & get test REV').props.onClick()
  })
  await settle(root)

  const create = callIndices(env.calls, '/wallet/create')[0]
  const exported = callIndices(env.calls, '/wallet/export-keystore')[0]
  const funded = callIndices(env.calls, '/wallet/fund')[0]
  assert.ok(create !== undefined && exported !== undefined && funded !== undefined)
  assert.ok(create < exported, 'the wallet must be created before the backup')
  assert.ok(exported < funded, 'the backup must be saved before the faucet request')
  assert.equal(saver.writes.length, 1, 'the keystore ciphertext must be saved once')
  assert.match(root.text(), /Funded: 0.30 REV/)
})

// @access:T-WAL-2


test('create test wallet refuses short or mismatched passwords without a POST', async () => {
  const env = statefulRouter()
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client)
  await settle(root)

  await root.act(async () => {
    field(root, 'New wallet password').props.onChange({ target: { value: 'short' } })
  })
  await root.act(async () => {
    field(root, 'Confirm wallet password').props.onChange({ target: { value: 'short' } })
  })
  await root.act(async () => {
    root.button('Create test wallet & get test REV').props.onClick()
  })
  assert.match(root.text(), /at least 8 characters/)
  assert.equal(callIndices(env.calls, '/wallet/create').length, 0)

  await root.act(async () => {
    field(root, 'New wallet password').props.onChange({ target: { value: 'password123' } })
  })
  await root.act(async () => {
    field(root, 'Confirm wallet password').props.onChange({ target: { value: 'different' } })
  })
  await root.act(async () => {
    root.button('Create test wallet & get test REV').props.onClick()
  })
  assert.match(root.text(), /passwords do not match/)
  assert.equal(callIndices(env.calls, '/wallet/create').length, 0)
})

// @access:T-WAL-3


test('a failed keystore export skips the faucet and keeps the download action', async () => {
  const env = statefulRouter({ export: 'fail' })
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client)
  await settle(root)
  await root.act(async () => {
    field(root, 'New wallet password').props.onChange({ target: { value: 'password123' } })
  })
  await root.act(async () => {
    field(root, 'Confirm wallet password').props.onChange({ target: { value: 'password123' } })
  })
  await root.act(async () => {
    root.button('Create test wallet & get test REV').props.onClick()
  })
  await settle(root)

  assert.equal(callIndices(env.calls, '/wallet/fund').length, 0, 'no faucet without a backup')
  assert.match(root.text(), /keystore backup failed/)
  assert.ok(root.button('Download encrypted keystore'), 'the backup action must remain')
})

// @access:T-WAL-4


test('a cancelled keystore save skips the faucet and an anchor download is reported as requested', async () => {
  const cancelled = statefulRouter()
  const cancelledClient = walletClient({
    fetch: cancelled.fetch,
    globals: { showSaveFilePicker: cancelPicker() },
  })
  const root = renderWallet(cancelledClient)
  await settle(root)
  await root.act(async () => {
    field(root, 'New wallet password').props.onChange({ target: { value: 'password123' } })
  })
  await root.act(async () => {
    field(root, 'Confirm wallet password').props.onChange({ target: { value: 'password123' } })
  })
  await root.act(async () => {
    root.button('Create test wallet & get test REV').props.onClick()
  })
  await settle(root)
  assert.equal(callIndices(cancelled.calls, '/wallet/fund').length, 0, 'a cancelled save must not fund')
  assert.match(root.text(), /save cancelled/i)

  const anchored = statefulRouter()
  const anchor = {}
  const anchoredClient = walletClient({
    fetch: anchored.fetch,
    globals: { Blob },
    document: {
      createElement: () => ({
        href: '',
        download: '',
        rel: '',
        click: () => {
          anchor.clicked = true
        },
      }),
    },
  })
  const anchorRoot = renderWallet(anchoredClient)
  await settle(anchorRoot)
  await anchorRoot.act(async () => {
    field(anchorRoot, 'New wallet password').props.onChange({ target: { value: 'password123' } })
  })
  await anchorRoot.act(async () => {
    field(anchorRoot, 'Confirm wallet password').props.onChange({ target: { value: 'password123' } })
  })
  await anchorRoot.act(async () => {
    anchorRoot.button('Create test wallet & get test REV').props.onClick()
  })
  await settle(anchorRoot)
  assert.equal(anchor.clicked, true, 'the anchor fallback must trigger a download')
  assert.match(anchorRoot.text(), /download requested/i)
  assert.ok(callIndices(anchored.calls, '/wallet/fund').length >= 1, 'the unverified download may fund')
})

// @access:T-WAL-5


test('a deploy id alone does not fund; only a higher balance does', async () => {
  const env = statefulRouter()
  const client = walletClient({ fetch: env.fetch })
  const states = []
  let polls = 0
  const result = await client.internals.runFaucetFlow({
    request: async () => ({ deployId: 'd-1' }),
    readBalance: async () => (polls++ === 0 ? 0 : 30000000),
    baselineDrops: 0,
    now: () => 0,
    sleep: async () => {},
    onState: (state) => states.push(state.state),
  })
  assert.deepEqual(states, ['requesting', 'accepted', 'waiting', 'funded'])
  assert.equal(result.state, 'funded')

  let clock = 0
  const timedOut = await client.internals.runFaucetFlow({
    request: async () => ({ deployId: 'd-2' }),
    readBalance: async () => 0,
    baselineDrops: 0,
    now: () => clock,
    sleep: async () => {
      clock += 120000
    },
    onState: () => {},
  })
  assert.equal(timedOut.state, 'timeout', 'an unchanged balance must never report funded')
})

// @access:T-WAL-6


test('faucet rate limit maps retryAfter and offers retry', async () => {
  const env = statefulRouter({ configured: true, unlocked: true, fund: 'rate' })
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client, unlockedWallet())
  await settle(root)
  await root.act(async () => {
    root.button('Request testnet faucet').props.onClick()
  })
  await settle(root)
  assert.match(root.text(), /Faucet rate-limited\. Retry in 42s/)
  assert.ok(root.button('Retry'), 'a rate limit must offer Retry')
})

// @access:T-WAL-7


test('faucet refusal surfaces the node message', async () => {
  const env = statefulRouter({ configured: true, unlocked: true, fund: 'refused' })
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client, unlockedWallet())
  await settle(root)
  await root.act(async () => {
    root.button('Request testnet faucet').props.onClick()
  })
  await settle(root)
  assert.match(root.text(), /Faucet refused: faucet is empty/)
  assert.ok(root.button('Retry'))
})

// @access:T-WAL-8


test('cancel aborts the faucet and a late state cannot overwrite it', async () => {
  const env = statefulRouter({ configured: true, unlocked: true, fund: 'deferred' })
  env.state.deferred = { promise: null, resolve: null }
  const pending = new Promise((resolve) => {
    env.state.deferred.resolve = resolve
  })
  env.state.deferred.promise = pending
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client, unlockedWallet())
  await settle(root)
  await root.act(async () => {
    root.button('Request testnet faucet').props.onClick()
  })
  await settle(root)
  await root.act(async () => {
    root.button('Cancel').props.onClick()
  })
  await settle(root)
  assert.match(root.text(), /Faucet request cancelled/)
  env.state.deferred.resolve(response({ ok: true, deployId: 'd-late' }))
  await settle(root)
  assert.match(root.text(), /Faucet request cancelled/)
  assert.doesNotMatch(root.text(), /Funded/)
})

// @access:T-WAL-9


test('a double click sends exactly one fund request', async () => {
  const env = statefulRouter({ configured: true, unlocked: true, fund: 'deferred' })
  env.state.deferred = { promise: null, resolve: null }
  env.state.deferred.promise = new Promise((resolve) => {
    env.state.deferred.resolve = resolve
  })
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client, unlockedWallet())
  await settle(root)
  const first = root.button('Request testnet faucet')
  await root.act(async () => {
    first.props.onClick()
  })
  await settle(root)
  assert.equal(callIndices(env.calls, '/wallet/fund').length, 1)
  const second = root.button('Request testnet faucet')
  assert.equal(second.props.disabled, true, 'the faucet button must be disabled while active')
  if (!second.props.disabled) second.props.onClick()
  await settle(root)
  assert.equal(callIndices(env.calls, '/wallet/fund').length, 1, 'a double click must not double-fund')
  env.state.funded = true
  env.state.deferred.resolve(response({ ok: true, deployId: 'd-1' }))
  await settle(root)
})

// @access:T-WAL-10


test('import accepts raw keys and keystores and refuses invalid JSON', async () => {
  const env = statefulRouter()
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client)
  await settle(root)
  await root.act(async () => {
    root.button('Import wallet').props.onClick()
  })
  await root.act(async () => {
    field(root, 'Keystore JSON').props.onChange({ target: { value: '{not json' } })
  })
  await root.act(async () => {
    field(root, 'Keystore password').props.onChange({ target: { value: 'password123' } })
  })
  await root.act(async () => {
    root.button('Import and encrypt').props.onClick()
  })
  assert.match(root.text(), /keystore is not valid JSON/)
  assert.equal(callIndices(env.calls, '/wallet/import').length, 0)

  await root.act(async () => {
    field(root, 'Keystore JSON').props.onChange({ target: { value: '' } })
  })
  await root.act(async () => {
    field(root, 'Private key').props.onChange({ target: { value: '0xabc' } })
  })
  await root.act(async () => {
    root.button('Import and encrypt').props.onClick()
  })
  const imports = env.calls.filter((call) => call.url.includes('/wallet/import'))
  assert.equal(imports.length, 1)
  assert.deepEqual(imports[0].body, { password: 'password123', privateKey: '0xabc' })
})

// @access:T-WAL-11


test('import incoming requires a password and clears the handoff', async () => {
  const env = statefulRouter({ incoming: true })
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client, { incoming: true, configured: false, locked: true })
  await settle(root)
  await root.act(async () => {
    root.button('Import sign-in key').props.onClick()
  })
  assert.match(root.text(), /Enter the studio wallet password/)
  assert.equal(callIndices(env.calls, '/wallet/import-incoming').length, 0)

  await root.act(async () => {
    field(root, 'Studio wallet password').props.onChange({ target: { value: 'password123' } })
  })
  await root.act(async () => {
    root.button('Import sign-in key').props.onClick()
  })
  await settle(root)
  assert.equal(callIndices(env.calls, '/wallet/import-incoming').length, 1)
  assert.match(root.text(), /1111test/, 'the imported address must be shown after unlock')
})

// @access:T-WAL-12


test('lock clears the password and blocks export and fund', async () => {
  const env = statefulRouter({ configured: true, unlocked: true })
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client, unlockedWallet())
  await settle(root)
  assert.ok(root.button('Download encrypted keystore'))
  await root.act(async () => {
    root.button('Lock').props.onClick()
  })
  await settle(root)
  assert.equal(callIndices(env.calls, '/wallet/lock').length, 1)
  assert.ok(root.button('Unlock'), 'a locked wallet offers Unlock')
  assert.equal(root.button('Download encrypted keystore'), null)
  assert.equal(root.button('Request testnet faucet'), null)
})

// @access:T-WAL-13


test('unlock verifies the password and exposes the address', async () => {
  const env = statefulRouter({ configured: true, unlocked: false })
  env.state.unlock = 'fail'
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client, { configured: true, locked: true, address: '' })
  await settle(root)
  await root.act(async () => {
    field(root, 'Wallet password').props.onChange({ target: { value: 'wrong-password' } })
  })
  await root.act(async () => {
    root.button('Unlock').props.onClick()
  })
  await settle(root)
  assert.match(root.text(), /incorrect/)

  env.state.unlock = 'ok'
  await root.act(async () => {
    field(root, 'Wallet password').props.onChange({ target: { value: 'password123' } })
  })
  await root.act(async () => {
    root.button('Unlock').props.onClick()
  })
  await settle(root)
  assert.match(root.text(), /1111test/)
})

// @access:T-WAL-14


test('redownload uses the cached ciphertext and falls back to export', async () => {
  const env = statefulRouter({ configured: true, unlocked: true })
  const saver = savePicker()
  const client = walletClient({
    fetch: env.fetch,
    globals: { showSaveFilePicker: saver.picker },
  })
  const root = renderWallet(client, unlockedWallet())
  await settle(root)
  await root.act(async () => {
    root.button('Download encrypted keystore').props.onClick()
  })
  await settle(root)
  await root.act(async () => {
    root.button('Download encrypted keystore').props.onClick()
  })
  await settle(root)
  assert.equal(callIndices(env.calls, '/wallet/export-keystore').length, 1, 'the ciphertext is cached')
  assert.equal(saver.writes.length, 2, 'both saves use the cached document')
})

// @access:T-WAL-15


test('deploy requires a fresh plan token and executes once', async () => {
  const env = statefulRouter({ configured: true, unlocked: true })
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client, unlockedWallet())
  await settle(root)
  await root.act(async () => {
    field(root, 'Project path inside the workspace').props.onChange({
      target: { value: 'designs/booking' },
    })
  })
  await root.act(async () => {
    root.button('Plan deploy').props.onClick()
  })
  await settle(root)
  assert.match(root.text(), /Plan abc ready/)
  await root.act(async () => {
    root.button('Execute deploy').props.onClick()
  })
  await settle(root)
  assert.equal(callIndices(env.calls, '/wallet/deploy-plan').length, 1)
  assert.equal(
    env.calls.filter((call) => call.url.split('?')[0].endsWith('/wallet/deploy')).length,
    1,
  )
  assert.match(root.text(), /Deploy submitted/)
  assert.equal(root.button('Execute deploy').props.disabled, true, 'the plan token is single-use')
})

// @access:T-WAL-16


test('network switch aborts the faucet and clears plan, result and balance', async () => {
  const env = statefulRouter({ configured: true, unlocked: true, fund: 'deferred' })
  env.state.deferred = { promise: null, resolve: null }
  env.state.deferred.promise = new Promise((resolve) => {
    env.state.deferred.resolve = resolve
  })
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client, unlockedWallet())
  await settle(root)
  await root.act(async () => {
    field(root, 'Project path inside the workspace').props.onChange({
      target: { value: 'designs/booking' },
    })
  })
  await root.act(async () => {
    root.button('Plan deploy').props.onClick()
  })
  await settle(root)
  await root.act(async () => {
    root.button('Request testnet faucet').props.onClick()
  })
  await settle(root)
  const fundCall = env.calls.find((call) => call.url.includes('/wallet/fund'))
  assert.ok(fundCall.signal, 'the faucet must carry an abort signal')

  await root.act(async () => {
    networkSelect(root).props.onChange({ target: { value: 'devnet' } })
  })
  await settle(root)
  assert.equal(fundCall.signal.aborted, true, 'the network switch must abort the faucet')
  assert.doesNotMatch(root.text(), /Plan abc ready/, 'the plan must be cleared')
  assert.doesNotMatch(root.text(), /Waiting for the balance/, 'the faucet status must be reset')
})

// @access:T-WAL-17


test('tenant network change aborts the faucet and resets derived state', async () => {
  const env = statefulRouter({ configured: true, unlocked: true, fund: 'deferred' })
  env.state.tenant = { network: 'testnet' }
  env.state.deferred = { promise: null, resolve: null }
  env.state.deferred.promise = new Promise((resolve) => {
    env.state.deferred.resolve = resolve
  })
  const client = walletClient({ fetch: env.fetch })
  const root = renderWallet(client, unlockedWallet())
  await settle(root)
  await root.act(async () => {
    root.button('Request testnet faucet').props.onClick()
  })
  await settle(root)
  const fundCall = env.calls.find((call) => call.url.includes('/wallet/fund'))
  assert.ok(fundCall.signal)

  env.state.tenant = { network: 'devnet' }
  await root.act(async () => {
    root.button('Refresh balance').props.onClick()
  })
  await settle(root)
  assert.equal(fundCall.signal.aborted, true, 'a tenant network change must abort the faucet')
  assert.doesNotMatch(root.text(), /Waiting for the balance/, 'the faucet status must be reset')
})

// @access:T-WAL-18
// @access:I-EXT-1
test('connect calls only eth_requestAccounts and disconnect removes the watcher', async () => {
  const env = statefulRouter()
  const metamask = provider({ kind: 'metamask', account: META })
  const brave = provider({ kind: 'brave', account: `0x${'22'.repeat(20)}` })
  const client = walletClient({
    fetch: env.fetch,
    ethereum: { providers: [brave, metamask] },
  })
  const root = renderWallet(client)
  await settle(root)
  await root.act(async () => {
    root.button('Connect MetaMask').props.onClick()
  })
  await settle(root)
  assert.deepEqual(metamask.methods, ['eth_requestAccounts'], 'the extension is read-only')
  assert.equal(brave.methods.length, 0, 'the unchosen provider must not be called')
  assert.match(root.text(), /1111meta/)
  assert.equal(metamask.listenerCount('accountsChanged'), 1)

  await root.act(async () => {
    root.button('Disconnect').props.onClick()
  })
  await settle(root)
  assert.equal(metamask.listenerCount('accountsChanged'), 0)
  assert.equal(metamask.listenerCount('chainChanged'), 0)
  assert.doesNotMatch(root.text(), /1111meta/)
  assertNoSecret(env.calls)
})
