// The read-only EIP-1193 surface this template uses: which wallet is injected and
// which account is selected. It never calls personal_sign, eth_sign or any
// transaction method, because MetaMask/Brave cannot produce a rholo deploy
// signature (DER secp256k1 over BLAKE2b-256 of the D-1 preimage).
export interface Eip1193Provider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>
  on?(event: string, listener: (...args: unknown[]) => void): void
  removeListener?(event: string, listener: (...args: unknown[]) => void): void
  isMetaMask?: boolean
  isBraveWallet?: boolean
  providers?: Eip1193Provider[]
}

export type InjectedKind = 'brave' | 'metamask' | 'injected'

export interface InjectedProvider {
  provider: Eip1193Provider
  kind: InjectedKind
}

export interface InjectedHandlers {
  onAccountsChanged?(accounts: string[]): void
  onChainChanged?(chainId: string): void
}

export function providerCandidates(root: unknown = globalThis): Eip1193Provider[] {
  const ethereum = (root as { ethereum?: Eip1193Provider }).ethereum
  if (!ethereum) return []
  return Array.isArray(ethereum.providers) && ethereum.providers.length > 0
    ? ethereum.providers.slice()
    : [ethereum]
}

export function providerKind(provider: Eip1193Provider | null | undefined): InjectedKind {
  if (!provider) return 'injected'
  // Brave also sets isMetaMask, so check isBraveWallet first.
  if (provider.isBraveWallet === true) return 'brave'
  if (provider.isMetaMask === true) return 'metamask'
  return 'injected'
}

export function providerLabel(kind: InjectedKind): string {
  return kind === 'brave' ? 'Brave Wallet' : kind === 'metamask' ? 'MetaMask' : 'Browser wallet'
}

export function pickInjectedProvider(root: unknown = globalThis): InjectedProvider | null {
  const candidates = providerCandidates(root)
  const brave = candidates.find((provider) => provider.isBraveWallet === true)
  const metamask = candidates.find(
    (provider) => provider.isMetaMask === true && provider.isBraveWallet !== true,
  )
  const provider = brave ?? metamask ?? candidates[0] ?? null
  return provider ? { provider, kind: providerKind(provider) } : null
}

export async function requestAccounts(provider: Eip1193Provider): Promise<string> {
  if (!provider || typeof provider.request !== 'function') {
    throw new Error('No browser wallet was detected.')
  }
  let accounts: unknown
  try {
    accounts = await provider.request({ method: 'eth_requestAccounts' })
  } catch (failure) {
    const candidate = failure as { code?: number; message?: string }
    if (candidate?.code === 4001) throw new Error('The wallet request was rejected.')
    throw new Error(candidate?.message || 'The wallet could not provide an account.')
  }
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw new Error('The wallet returned no account.')
  }
  return String(accounts[0]).toLowerCase()
}

export function watchInjectedProvider(
  provider: Eip1193Provider,
  handlers: InjectedHandlers,
): () => void {
  if (!provider || typeof provider.on !== 'function') return () => {}
  const onAccounts = (...args: unknown[]) => {
    const accounts = args[0]
    handlers.onAccountsChanged?.(Array.isArray(accounts) ? accounts.map(String) : [])
  }
  const onChain = (...args: unknown[]) => {
    handlers.onChainChanged?.(String(args[0] ?? ''))
  }
  provider.on('accountsChanged', onAccounts)
  provider.on('chainChanged', onChain)
  return () => {
    if (typeof provider.removeListener === 'function') {
      provider.removeListener('accountsChanged', onAccounts)
      provider.removeListener('chainChanged', onChain)
    }
  }
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider
  }
}
