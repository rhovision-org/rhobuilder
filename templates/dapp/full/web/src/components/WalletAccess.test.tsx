import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { revAddressOfEthAddress } from '../lib/rev'
import WalletAccess from './WalletAccess'

const ETH = `0x${'11'.repeat(20)}`
const REV = revAddressOfEthAddress(ETH)

function provider() {
  const methods: string[] = []
  return {
    methods,
    isMetaMask: true,
    async request({ method }: { method: string }) {
      methods.push(method)
      return method === 'eth_requestAccounts' ? [ETH] : []
    },
    on() {},
    removeListener() {},
  }
}

function balance(value: number) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ expr: [{ ExprInt: { data: value } }] }),
  } as unknown as Response
}

function faucet(value: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => value,
  } as unknown as Response
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('WalletAccess', () => {
  // @access:TP-COMP-CONNECT

  it('WalletAccess renders the derived address and balance', async () => {
    vi.stubGlobal('ethereum', provider())
    vi.stubGlobal('fetch', vi.fn(async () => balance(30_000_000)))
    render(<WalletAccess />)

    fireEvent.click(screen.getByRole('button', { name: /Connect MetaMask or Brave Wallet/ }))
    await screen.findByText(REV)
    await screen.findByText('0.30000000 REV')
    expect(document.body.textContent).toContain('Wallet access (read-only)')
  })

  // @access:TP-COMP-SWITCH


  it('a network switch aborts the faucet and clears the balance', async () => {
    let faucetSignal: AbortSignal | undefined
    vi.stubGlobal('ethereum', provider())
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.includes('api/faucet')) {
          faucetSignal = init?.signal ?? undefined
          return new Promise<Response>(() => {})
        }
        if (url.includes('explore-deploy')) {
          if (faucetSignal) return new Promise<Response>(() => {})
          return balance(30_000_000)
        }
        return balance(0)
      }),
    )
    render(<WalletAccess />)
    fireEvent.click(screen.getByRole('button', { name: /Connect MetaMask or Brave Wallet/ }))
    await screen.findByText(REV)
    await screen.findByText('0.30000000 REV')

    fireEvent.click(screen.getByRole('button', { name: 'Request test REV' }))
    await screen.findByRole('status')
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'devnet' } })

    expect(faucetSignal?.aborted).toBe(true)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByText('loading…')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Request test REV' })).toBeNull()
  })

  // @access:TP-COMP-FAUCET


  it('cancel and retry drive the faucet state machine', async () => {
    let mode: 'rate' | 'ok' = 'rate'
    let faucetCalls = 0
    vi.stubGlobal('ethereum', provider())
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.includes('api/faucet')) {
          faucetCalls += 1
          if (mode === 'rate') {
            return faucet({ ok: false, error: 'slow down', retryAfter: 42 }, 429)
          }
          return new Promise<Response>((resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), {
              once: true,
            })
          })
        }
        return balance(mode === 'rate' ? 0 : 30_000_000)
      }),
    )
    render(<WalletAccess />)
    fireEvent.click(screen.getByRole('button', { name: /Connect MetaMask or Brave Wallet/ }))
    await screen.findByText(REV)

    fireEvent.click(screen.getByRole('button', { name: 'Request test REV' }))
    await screen.findByText(/Faucet rate-limited\. Retry in 42s/)
    mode = 'ok'
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(faucetCalls).toBe(2))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    await screen.findByText('Faucet request cancelled.')
  })
})
