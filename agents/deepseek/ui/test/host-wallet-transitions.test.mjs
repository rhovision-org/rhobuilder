// Host wallet route transitions: locked -> unlocked, plan -> execute, in-flight funding,
// balance visibility, network profiles and secret stripping. Bound to access/intent.json.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { argvLog, call, designApi, post } from './host-support.mjs'

const REV_TEST_ADDRESS =
  '11112VYAt8rUGNRRZX3eJdgagaAhtWTK8Js7F7X5iqddMVqyDTtYau'
const WALLET = { path: 'wallet.json', configured: true, address: '1111test' }

// @access:H-EXPORT-LOCKED


test('export-keystore returns 409 while locked', async () => {
  const { api, command } = designApi({ wallet: WALLET })
  await post(api, '/rhobuilder/api/wallet/lock', {})
  const res = await post(api, '/rhobuilder/api/wallet/export-keystore', {})
  assert.equal(res.status, 409)
  assert.equal(
    argvLog(command).filter((line) => line.includes('wallet export-keystore')).length,
    0,
    'a locked export must not invoke the CLI',
  )
})

// @access:H-FUND-LOCKED


test('wallet fund returns 409 while locked', async () => {
  const { api, command } = designApi({ wallet: WALLET })
  await post(api, '/rhobuilder/api/wallet/lock', {})
  const res = await post(api, '/rhobuilder/api/wallet/fund', {
    network: 'testnet',
    confirm: true,
  })
  assert.equal(res.status, 409)
  assert.equal(
    argvLog(command).filter((line) => line.includes('wallet fund')).length,
    0,
    'a locked fund must not invoke the CLI',
  )
})

// @access:H-DEPLOY-LOCKED


test('wallet deploy returns 409 while locked', async () => {
  const { api, command } = designApi({ wallet: WALLET })
  await post(api, '/rhobuilder/api/wallet/lock', {})
  const res = await post(api, '/rhobuilder/api/wallet/deploy', {
    project: 'project',
    network: 'testnet',
    confirm: true,
  })
  assert.equal(res.status, 409)
  assert.equal(
    argvLog(command).filter((line) => line.includes('deploy execute')).length,
    0,
    'a locked deploy must not invoke the CLI',
  )
})

// @access:H-FUND-429


test('a second concurrent fund returns 429', async () => {
  const { api, command } = designApi({ wallet: WALLET })
  const unlocked = await post(api, '/rhobuilder/api/wallet/unlock', {
    password: 'slow-password',
  })
  assert.equal(unlocked.status, 200)
  const body = { network: 'testnet', confirm: true }
  const [first, second] = await Promise.all([
    post(api, '/rhobuilder/api/wallet/fund', body),
    post(api, '/rhobuilder/api/wallet/fund', body),
  ])
  assert.deepEqual([first.status, second.status].sort(), [200, 429])
  assert.equal(
    argvLog(command).filter(
      (line) => line.includes('wallet fund') && line.includes('--execute'),
    ).length,
    1,
    'only one faucet execution may run',
  )
})

// @access:H-FUND-ARGV


test('fund executes the stored plan with live flags only off devnet', async () => {
  const { api, command } = designApi({ wallet: WALLET })
  await post(api, '/rhobuilder/api/wallet/unlock', { password: 'correct horse' })
  const testnet = await post(api, '/rhobuilder/api/wallet/fund', {
    network: 'testnet',
    confirm: true,
  })
  assert.equal(testnet.status, 200)
  const devnet = await post(api, '/rhobuilder/api/wallet/fund', {
    network: 'devnet',
    confirm: true,
  })
  assert.equal(devnet.status, 200)
  const executes = argvLog(command).filter(
    (line) => line.includes('wallet fund') && line.includes('--execute'),
  )
  const testnetLine = executes.find((line) => line.includes('--network testnet'))
  assert.ok(testnetLine)
  assert.match(testnetLine, /--allow-live/)
  assert.match(testnetLine, /--confirm faucet-token/)
  assert.match(testnetLine, /--out /)
  assert.match(testnetLine, /--password-stdin/)
  const devnetLine = executes.find((line) => line.includes('--network devnet'))
  assert.ok(devnetLine)
  assert.doesNotMatch(devnetLine, /--allow-live/)
})

// @access:H-DEPLOY-TTL


test('deploy plan expires and can be executed only once', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rhobuilder-wallet-ttl-'))
  mkdirSync(join(workspace, 'project'))
  const { api } = designApi({ workspace, wallet: WALLET })
  await post(api, '/rhobuilder/api/wallet/unlock', { password: 'correct horse' })
  const planBody = { project: 'project', network: 'testnet' }
  assert.equal((await post(api, '/rhobuilder/api/wallet/deploy-plan', planBody)).status, 200)
  const executeBody = { project: 'project', network: 'testnet', confirm: true }
  assert.equal((await post(api, '/rhobuilder/api/wallet/deploy', executeBody)).status, 200)
  assert.equal(
    (await post(api, '/rhobuilder/api/wallet/deploy', executeBody)).status,
    409,
    'a plan is single-use',
  )

  assert.equal((await post(api, '/rhobuilder/api/wallet/deploy-plan', planBody)).status, 200)
  const realNow = Date.now
  Date.now = () => realNow() + 11 * 60 * 1000
  try {
    assert.equal(
      (await post(api, '/rhobuilder/api/wallet/deploy', executeBody)).status,
      409,
      'an expired plan must be refused',
    )
  } finally {
    Date.now = realNow
  }
})

// @access:H-BALANCE-1


test('wallet status includes balance only for an unlocked session', async () => {
  const { api } = designApi({ wallet: WALLET })
  await post(api, '/rhobuilder/api/wallet/lock', {})
  const locked = await call(api, '/rhobuilder/api/wallet?network=testnet&balance=1')
  assert.equal(locked.status, 200)
  const lockedValue = JSON.parse(locked.body)
  assert.equal(lockedValue.locked, true)
  assert.equal('balance' in lockedValue, false, 'a locked session exposes no balance')
  assert.doesNotMatch(locked.body, /password/)

  await post(api, '/rhobuilder/api/wallet/unlock', { password: 'correct horse' })
  const unlocked = await call(api, '/rhobuilder/api/wallet?network=testnet&balance=1')
  const value = JSON.parse(unlocked.body)
  assert.equal(value.locked, false)
  assert.equal(value.balance.balanceDrops, 123)
  assert.doesNotMatch(unlocked.body, /password/)
})

// @access:H-NETWORK-1


test('network route returns profiles and rejects unknown networks', async () => {
  const { api } = designApi({})
  const devnet = await call(api, '/rhobuilder/api/network?name=devnet')
  assert.equal(devnet.status, 200)
  const value = JSON.parse(devnet.body)
  assert.equal(value.network, 'devnet')
  assert.equal(value.profile.status, 'local')
  assert.equal(value.profile.deploy, 'allowed')
  assert.equal(value.probe.ok, true)

  const testnet = await call(api, '/rhobuilder/api/network?name=testnet')
  assert.equal(testnet.status, 200)
  const testnetValue = JSON.parse(testnet.body)
  assert.equal(testnetValue.profile.deploy, 'gated')

  const mainnet = await call(api, '/rhobuilder/api/network?name=mainnet')
  assert.equal(mainnet.status, 200)
  assert.equal(JSON.parse(mainnet.body).profile.deploy, 'refused')

  const unknown = await call(api, '/rhobuilder/api/network?name=regtest')
  assert.equal(unknown.status, 400)
})

// @access:H-SECRET-1
// @access:I-SECRET-1
test('no wallet route returns a password, key or ciphertext except export', async () => {
  const { api } = designApi({ wallet: WALLET })
  const responses = [
    await call(api, '/rhobuilder/api/wallet?network=testnet'),
    await post(api, '/rhobuilder/api/wallet/connect', { ethAddress: `0x${'11'.repeat(20)}` }),
    await call(api, `/rhobuilder/api/wallet/balance?network=testnet&address=${REV_TEST_ADDRESS}`),
    await post(api, '/rhobuilder/api/wallet/fund-address', {
      network: 'testnet',
      address: REV_TEST_ADDRESS,
      confirm: true,
    }),
    await post(api, '/rhobuilder/api/wallet/unlock', { password: 'correct horse' }),
  ]
  for (const res of responses) {
    assert.doesNotMatch(res.body, /password|privateKey|keystore|ciphertext/i)
  }
})

// @access:H-SANITIZE-1


test('wallet responses omit secret fields from CLI output', async () => {
  const { api } = designApi({ wallet: WALLET })
  const res = await post(api, '/rhobuilder/api/wallet/unlock', {
    password: 'sanitize-leak',
  })
  assert.equal(res.status, 200)
  assert.equal(JSON.parse(res.body).address, '1111test')
  assert.doesNotMatch(res.body, /sanitize-leak|leaked-password|leaked-private-key|leaked-keystore/)
})
