// Black-box route tests for the REV gateway. The real server is spawned against a local
// fake node/faucet; no live network, tenant unit or systemd is touched.
import assert from 'node:assert/strict'
import test from 'node:test'

import * as W from '../src/wallet-core.mjs'
import {
  newAccount,
  origin,
  request,
  startFakeNode,
  startGateway,
} from './helpers.mjs'

async function withGateway(options, run) {
  const node = options.node ?? (await startFakeNode(options.nodeOptions))
  const gateway = await startGateway({ node, env: options.env, tenants: options.tenants })
  try {
    await run({ node, gateway })
  } finally {
    await gateway.close()
    await node.close()
  }
}

// @access:G-BAL-CACHE


test('balance serves a cached value within the window', async () => {
  await withGateway({}, async ({ node, gateway }) => {
    const address = newAccount().address
    const path = `/api/balance?network=testnet&address=${encodeURIComponent(address)}`
    const first = await request(gateway.port, path)
    assert.equal(first.status, 200)
    assert.equal(first.json.balanceDrops, 12_345_678)
    assert.notEqual(first.json.cached, true)
    const second = await request(gateway.port, path)
    assert.equal(second.status, 200)
    assert.equal(second.json.cached, true)
    assert.equal(
      node.state.calls.filter((call) => call.url.includes('explore-deploy')).length,
      1,
      'the cache must avoid a second node read',
    )
  })
})

// @access:G-BAL-RATE


test('balance rate limit returns 429 with retryAfter', async () => {
  await withGateway({ env: { BALANCE_IP_LIMIT: '2' } }, async ({ gateway }) => {
    const address = newAccount().address
    const path = `/api/balance?network=testnet&address=${encodeURIComponent(address)}`
    assert.equal((await request(gateway.port, path)).status, 200)
    assert.equal((await request(gateway.port, path)).status, 200)
    const blocked = await request(gateway.port, path)
    assert.equal(blocked.status, 429)
    assert.ok(blocked.json.retryAfter >= 1)
  })
})

// @access:G-BAL-BUSY


test('balance returns 503 while busy and 502 on node failure', async () => {
  await withGateway(
    { nodeOptions: { delayMs: 300 }, env: { BALANCE_MAX_INFLIGHT: '1' } },
    async ({ node, gateway }) => {
      const address = newAccount().address
      const path = `/api/balance?network=testnet&address=${encodeURIComponent(address)}`
      const [first, second] = await Promise.all([
        request(gateway.port, path),
        request(gateway.port, path),
      ])
      assert.deepEqual([first.status, second.status].sort(), [200, 503])

      node.state.delayMs = 0
      node.state.balanceFail = true
      const failed = await request(
        gateway.port,
        `/api/balance?network=testnet&address=${encodeURIComponent(newAccount().address)}`,
      )
      assert.equal(failed.status, 502)
    },
  )
})

// @access:G-FAUCET-FLOW


test('faucet reports accepted then funded after a balance increase', async () => {
  await withGateway({}, async ({ node, gateway }) => {
    const address = newAccount().address
    const res = await request(gateway.port, '/api/faucet', {
      method: 'POST',
      headers: origin(),
      body: { network: 'testnet', address },
    })
    assert.equal(res.status, 200)
    assert.equal(res.json.status, 'success')
    assert.equal(res.json.deployId, 'd-1')
    assert.equal(node.state.faucetCalls, 1)
    assert.ok(
      node.state.calls.filter((call) => call.url.includes('/deploy-status/')).length >= 1,
      'funding is confirmed from the deploy status, not the submit reply',
    )
  })
})

// @access:G-FAUCET-PENDING


test('a pending faucet returns 202 and the next request returns 429', async () => {
  await withGateway(
    { nodeOptions: { status: 'pending' }, env: { FAUCET_WAIT_MS: '80', FAUCET_POLL_MS: '20' } },
    async ({ gateway }) => {
      const address = newAccount().address
      const body = { network: 'testnet', address }
      const first = await request(gateway.port, '/api/faucet', {
        method: 'POST',
        headers: origin(),
        body,
      })
      assert.equal(first.status, 202)
      assert.equal(first.json.status, 'pending')
      assert.ok(first.json.retryAfter >= 1)
      const second = await request(gateway.port, '/api/faucet', {
        method: 'POST',
        headers: origin(),
        body,
      })
      assert.equal(second.status, 429)
    },
  )
})

// @access:G-FAUCET-CLEAR


test('a failed faucet clears its inflight and cooldown state', async () => {
  await withGateway({ nodeOptions: { status: 'error' } }, async ({ gateway }) => {
    const address = newAccount().address
    const body = { network: 'testnet', address, wait: false }
    const first = await request(gateway.port, '/api/faucet', {
      method: 'POST',
      headers: origin(),
      body,
    })
    assert.equal(first.status, 200)
    await new Promise((resolve) => setTimeout(resolve, 200))
    const retry = await request(gateway.port, '/api/faucet', {
      method: 'POST',
      headers: origin(),
      body,
    })
    assert.equal(retry.status, 200, 'a failed waiter must clear the cooldown for Retry')
  })
})

// @access:G-FAUCET-WAITERS


test('faucet returns 503 at the waiter cap', async () => {
  await withGateway(
    {
      nodeOptions: { status: 'pending' },
      env: { FAUCET_MAX_WAITERS: '1', FAUCET_WAIT_MS: '5000', FAUCET_POLL_MS: '1000' },
    },
    async ({ node, gateway }) => {
      const first = await request(gateway.port, '/api/faucet', {
        method: 'POST',
        headers: origin(),
        body: { network: 'testnet', address: newAccount().address, wait: false },
      })
      assert.equal(first.status, 200)
      const second = await request(gateway.port, '/api/faucet', {
        method: 'POST',
        headers: origin(),
        body: { network: 'testnet', address: newAccount().address, wait: false },
      })
      assert.equal(second.status, 503)
      assert.equal(node.state.faucetCalls, 1, 'the over-cap request must not reach the node')
    },
  )
})

// @access:G-ORIGIN


test('state-changing routes require Origin and ignore untrusted forwarded IPs', async () => {
  await withGateway({}, async ({ gateway }) => {
    const body = { network: 'testnet', address: newAccount().address, wait: false }
    const missing = await request(gateway.port, '/api/faucet', { method: 'POST', body })
    assert.equal(missing.status, 403)
    const forged = await request(gateway.port, '/api/faucet', {
      method: 'POST',
      headers: { origin: 'http://evil.test' },
      body,
    })
    assert.equal(forged.status, 403)
    const accepted = await request(gateway.port, '/api/faucet', {
      method: 'POST',
      headers: origin(),
      body,
    })
    assert.equal(accepted.status, 200)
  })

  await withGateway(
    { env: { TRUSTED_PROXY: 'none', BALANCE_IP_LIMIT: '1' } },
    async ({ gateway }) => {
      const address = newAccount().address
      const path = `/api/balance?network=testnet&address=${encodeURIComponent(address)}`
      const first = await request(gateway.port, path, {
        headers: { 'x-forwarded-for': '198.51.100.1' },
      })
      assert.equal(first.status, 200)
      const second = await request(gateway.port, path, {
        headers: { 'x-forwarded-for': '198.51.100.2' },
      })
      assert.equal(second.status, 429, 'an untrusted X-Forwarded-For must not reset the limit')
    },
  )
})

// @access:G-AUTH


test('challenge login verifies the signature and refuses an unfunded address', async () => {
  await withGateway({ nodeOptions: { balance: 0 } }, async ({ gateway }) => {
    const account = newAccount()
    const challenge = await request(gateway.port, '/api/challenge', {
      method: 'POST',
      headers: origin(),
      body: { network: 'testnet' },
    })
    assert.equal(challenge.status, 200)
    assert.ok(challenge.json.challenge.includes('rhobuilder login'))

    const wrong = await request(gateway.port, '/api/login', {
      method: 'POST',
      headers: origin(),
      body: {
        id: challenge.json.id,
        network: 'testnet',
        publicKey: account.publicKey,
        signature: '00'.repeat(65),
      },
    })
    assert.equal(wrong.status, 401)

    const next = await request(gateway.port, '/api/challenge', {
      method: 'POST',
      headers: origin(),
      body: { network: 'testnet' },
    })
    const signature = W.signChallenge(account.secret, next.json.challenge)
    const valid = await request(gateway.port, '/api/login', {
      method: 'POST',
      headers: origin(),
      body: {
        id: next.json.id,
        network: 'testnet',
        publicKey: account.publicKey,
        signature,
      },
    })
    assert.equal(valid.status, 403, 'a verified signature with no REV is refused')
    assert.equal(valid.json.address, account.address)
    assert.equal(valid.headers['set-cookie'], undefined)

    const replay = await request(gateway.port, '/api/login', {
      method: 'POST',
      headers: origin(),
      body: {
        id: next.json.id,
        network: 'testnet',
        publicKey: account.publicKey,
        signature,
      },
    })
    assert.equal(replay.status, 400, 'a challenge is single-use')
  })
})

// @access:G-TENANT


test('tenant hosts refuse unknown and inactive tenants', async () => {
  const id = 'abcdefabcdef'
  const tenants = {
    [id]: { id, address: '1111test', network: 'testnet', port: 1, lastSeen: Date.now() },
  }
  await withGateway({ tenants }, async ({ gateway }) => {
    const inactive = await request(gateway.port, '/', {
      host: `${id}.tenant.test`,
    })
    assert.equal(inactive.status, 503)
    const unknown = await request(gateway.port, '/', {
      host: 'aaaaaaaaaaaa.tenant.test',
    })
    assert.equal(unknown.status, 404)
    const health = await request(gateway.port, '/healthz')
    assert.equal(health.status, 200)
  })
})
