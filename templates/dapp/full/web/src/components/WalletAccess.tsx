import { useEffect, useRef, useState } from 'react'
import { DEFAULT_NETWORK, MAINNET_DISABLED_REASON, NETWORKS, type NetworkConfig } from '../config'
import {
  pickInjectedProvider,
  providerCandidates,
  providerKind,
  providerLabel,
  requestAccounts,
  watchInjectedProvider,
  type Eip1193Provider,
  type InjectedKind,
} from '../lib/eip1193'
import { revAddressOfEthAddress } from '../lib/rev'
import { faucetCopy, readBalance, requestFaucet, runFaucetFlow, type FaucetState } from '../lib/rholo'

export default function WalletAccess() {
  const [networkId, setNetworkId] = useState<string>(DEFAULT_NETWORK)
  const [kind, setKind] = useState<InjectedKind | null>(null)
  const [account, setAccount] = useState('')
  const [address, setAddress] = useState('')
  const [balance, setBalance] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [faucet, setFaucet] = useState<FaucetState>({ state: 'idle' })
  const flow = useRef({ id: 0, controller: null as AbortController | null })
  const watcher = useRef<(() => void) | null>(null)
  const network = NETWORKS.find((item) => item.id === networkId) ?? NETWORKS[1]

  const refresh = async (target: string, selected: NetworkConfig) => {
    if (!target) return
    try {
      const next = await readBalance(selected, target)
      setBalance(next)
      setError('')
    } catch (failure) {
      setBalance(null)
      setError(failure instanceof Error ? failure.message : 'balance unavailable')
    }
  }

  const adopt = (ethAccount: string, walletKind: InjectedKind) => {
    const nextAddress = revAddressOfEthAddress(ethAccount)
    setAccount(ethAccount)
    setAddress(nextAddress)
    setKind(walletKind)
    void refresh(nextAddress, network)
  }

  const connect = async (selected?: { provider: Eip1193Provider; kind: InjectedKind }) => {
    setError('')
    const detected = selected ?? pickInjectedProvider()
    if (!detected) {
      setError('No MetaMask or Brave Wallet was detected. Install one in this browser.')
      return
    }
    try {
      const ethAccount = await requestAccounts(detected.provider)
      adopt(ethAccount, detected.kind)
      watcher.current?.()
      watcher.current = watchInjectedProvider(detected.provider, {
        onAccountsChanged: (accounts) => {
          if (!accounts.length) {
            setAccount('')
            setAddress('')
            setBalance(null)
            return
          }
          adopt(String(accounts[0]).toLowerCase(), detected.kind)
        },
        onChainChanged: () =>
          setError(
            'The browser wallet changed its EVM chain. The rholo network selector is separate.',
          ),
      })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'connect failed')
    }
  }

  useEffect(() => {
    if (address) void refresh(address, network)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [networkId])

  useEffect(() => () => watcher.current?.(), [])

  const startFaucet = async () => {
    if (!address || !network.faucet) return
    const id = flow.current.id + 1
    flow.current.id = id
    flow.current.controller?.abort()
    const controller = new AbortController()
    flow.current.controller = controller
    const result = await runFaucetFlow({
      request: (signal) => requestFaucet(network, address, fetch, signal),
      readBalance: (signal) => readBalance(network, address, fetch, signal),
      baselineDrops: balance ?? 0,
      signal: controller.signal,
      onState: (state) => {
        if (flow.current.id === id) setFaucet(state)
      },
    })
    if (flow.current.id === id && result.state === 'funded') {
      void refresh(address, network)
    }
  }

  const cancel = () => {
    flow.current.controller?.abort()
    flow.current.id += 1
    setFaucet({ state: 'cancelled' })
  }

  const active =
    faucet.state === 'requesting' || faucet.state === 'accepted' || faucet.state === 'waiting'
  const retryable = ['timeout', 'rate_limited', 'refused'].includes(faucet.state)
  const injectedChoices = (() => {
    const seen = new Set<string>()
    return providerCandidates()
      .map((provider) => ({ provider, kind: providerKind(provider) }))
      .filter((item) => {
        if (seen.has(item.kind)) return false
        seen.add(item.kind)
        return true
      })
  })()

  return (
    <section
      style={{
        display: 'grid',
        gap: 12,
        marginTop: 28,
        padding: 16,
        border: '1px solid #d6d3d1',
        borderRadius: 12,
      }}
    >
      <h2 style={{ margin: 0 }}>Wallet access (read-only)</h2>
      <p style={{ margin: 0 }}>
        Connect MetaMask or Brave Wallet to see the matching rholo address, its REV balance and
        request test REV. MetaMask and Brave cannot sign rholo deploys; signed writes remain
        CLI-only with an encrypted local wallet.
      </p>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <span>rholo network</span>
        <select
          value={networkId}
          onChange={(event) => {
            flow.current.controller?.abort()
            flow.current.id += 1
            setFaucet({ state: 'idle' })
            setBalance(null)
            setNetworkId(event.target.value)
          }}
        >
          {NETWORKS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
          <option value="mainnet" disabled>{`Mainnet (${MAINNET_DISABLED_REASON})`}</option>
        </select>
      </label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {kind ? (
          <button type="button" onClick={() => connect()}>
            {`Connected ${providerLabel(kind)}`}
          </button>
        ) : injectedChoices.length > 1 ? (
          injectedChoices.map((item) => (
            <button key={item.kind} type="button" onClick={() => connect(item)}>
              {`Connect ${providerLabel(item.kind)}`}
            </button>
          ))
        ) : (
          <button type="button" onClick={() => connect()}>
            Connect MetaMask or Brave Wallet
          </button>
        )}
        {network.faucet && address && (
          <button type="button" onClick={startFaucet} disabled={active}>
            Request test REV
          </button>
        )}
        {active && (
          <button type="button" onClick={cancel}>
            Cancel
          </button>
        )}
        {retryable && (
          <button type="button" onClick={startFaucet}>
            Retry
          </button>
        )}
      </div>
      {account && (
        <p style={{ margin: 0 }}>
          Ethereum: <code>{account}</code>
        </p>
      )}
      {address && (
        <p style={{ margin: 0 }}>
          REV: <code>{address}</code>
        </p>
      )}
      {address && (
        <p style={{ margin: 0 }}>
          Balance:{' '}
          <strong>
            {balance == null ? 'loading…' : `${(balance / 100000000).toFixed(8)} REV`}
          </strong>
        </p>
      )}
      {faucet.state !== 'idle' && (
        <p role="status" style={{ margin: 0 }}>
          {faucetCopy(faucet)}
        </p>
      )}
      {error && (
        <p role="alert" style={{ margin: 0, color: '#b91c1c' }}>
          {error}
        </p>
      )}
      {network.faucet === null && address && (
        <p style={{ margin: 0, opacity: 0.75 }}>
          {network.label} has no browser faucet; fund the address from the devnet validator.
        </p>
      )}
    </section>
  )
}
