import { describe, expect, it } from 'vitest'

import { NETWORKS } from '../config'
import type { FaucetState } from './rholo'
import { readBalance, requestFaucet, runFaucetFlow } from './rholo'

const network = NETWORKS[1]
const address = '1111test'

function json(value: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => value,
  } as unknown as Response
}

describe('rholo module', () => {
  // @access:TP-RHOLO-BAL

  it('readBalance parses ExprInt and refuses a non-numeric answer', async () => {
    const good = async () => json({ expr: [{ ExprInt: { data: '30000000' } }] })
    await expect(readBalance(network, address, good as typeof fetch)).resolves.toBe(30_000_000)

    const bad = async () => json({ expr: [{ ExprInt: { data: 'not-a-number' } }] })
    await expect(readBalance(network, address, bad as typeof fetch)).rejects.toThrow(
      /did not answer with a REV balance/,
    )
  })

  // @access:TP-RHOLO-FAUCET


  it('requestFaucet maps 429 retryAfter and ok:false', async () => {
    const limited = async () =>
      json({ ok: false, error: 'slow down', retryAfter: 42 }, 429)
    const error = (await requestFaucet(network, address, limited as typeof fetch).catch(
      (failure) => failure,
    )) as Error & { retryAfter?: number }
    expect(error.message).toBe('slow down')
    expect(error.retryAfter).toBe(42)

    const refused = async () => json({ ok: false, error: 'faucet empty' })
    await expect(
      requestFaucet(network, address, refused as typeof fetch),
    ).rejects.toThrow('faucet empty')
  })

  // @access:TP-RHOLO-FLOW


  it('runFaucetFlow waits for a balance increase and never trusts a deploy id', async () => {
    const states: FaucetState['state'][] = []
    let polls = 0
    const result = await runFaucetFlow({
      request: async () => ({ deployId: 'd-1' }),
      readBalance: async () => (polls++ === 0 ? 0 : 30_000_000),
      baselineDrops: 0,
      now: () => 0,
      sleep: async () => {},
      onState: (state) => states.push(state.state),
    })
    expect(states).toEqual(['requesting', 'accepted', 'waiting', 'funded'])
    expect(result.state).toBe('funded')
    expect(result.drops).toBe(30_000_000)
  })

  // @access:TP-RHOLO-ABORT


  it('runFaucetFlow cancels on abort and times out', async () => {
    const controller = new AbortController()
    const cancelled = runFaucetFlow({
      request: async () => {
        controller.abort()
        return { deployId: 'd-1' }
      },
      readBalance: async () => 0,
      signal: controller.signal,
      now: () => 0,
      sleep: async () => {},
      onState: () => {},
    })
    await expect(cancelled).resolves.toMatchObject({ state: 'cancelled' })

    let clock = 0
    const timedOut = await runFaucetFlow({
      request: async () => ({ deployId: 'd-2' }),
      readBalance: async () => 0,
      now: () => clock,
      sleep: async () => {
        clock += 120_000
      },
      onState: () => {},
    })
    expect(timedOut.state).toBe('timeout')
  })
})
