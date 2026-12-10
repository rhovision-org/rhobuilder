import { describe, expect, it } from 'vitest'

import {
  requestAccounts,
  watchInjectedProvider,
  type Eip1193Provider,
} from './eip1193'

function provider() {
  const methods: string[] = []
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  return {
    methods,
    isMetaMask: true,
    async request({ method }: { method: string }) {
      methods.push(method)
      return method === 'eth_requestAccounts' ? [`0x${'11'.repeat(20)}`] : []
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener])
    },
    removeListener(event: string, listener: (...args: unknown[]) => void) {
      listeners.set(
        event,
        (listeners.get(event) ?? []).filter((item) => item !== listener),
      )
    },
    listenerCount(event: string) {
      return (listeners.get(event) ?? []).length
    },
  }
}

describe('read-only EIP-1193 helpers', () => {
  // @access:TP-EIP-READONLY

  it('requestAccounts calls only eth_requestAccounts', async () => {
    const metamask = provider()
    await expect(requestAccounts(metamask as Eip1193Provider)).resolves.toBe(
      `0x${'11'.repeat(20)}`,
    )
    expect(metamask.methods).toEqual(['eth_requestAccounts'])
  })

  // @access:TP-EIP-WATCH


  it('watchInjectedProvider removes both listeners', () => {
    const metamask = provider()
    const unwatch = watchInjectedProvider(metamask as Eip1193Provider, {})
    expect(metamask.listenerCount('accountsChanged')).toBe(1)
    expect(metamask.listenerCount('chainChanged')).toBe(1)
    unwatch()
    expect(metamask.listenerCount('accountsChanged')).toBe(0)
    expect(metamask.listenerCount('chainChanged')).toBe(0)
  })

  // @access:TP-SCAN


  it('template source contains no signing or transaction RPC outside the read-only allowlist', () => {
    const sources = import.meta.glob('../**/*.{ts,tsx}', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>
    const code = Object.entries(sources)
      .filter(([name]) => !name.includes('.test.'))
      .map(([, source]) => source)
      .join('\n')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
    for (const forbidden of [
      'personal_sign',
      'eth_sign',
      'eth_signTypedData',
      'eth_sendTransaction',
      'wallet_switchEthereumChain',
    ]) {
      expect(code).not.toContain(forbidden)
    }
    expect(code).toContain('eth_requestAccounts')
  })
})
