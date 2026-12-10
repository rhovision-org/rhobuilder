export interface NetworkConfig {
  id: 'devnet' | 'testnet'
  label: string
  node: string
  explore: string
  faucet: string | null
  writable: boolean
}

const testnetNode = import.meta.env.VITE_RHOLO_NODE || 'https://testnet.rhobot.net'
const testnetExplore = import.meta.env.VITE_RHOLO_EXPLORE || testnetNode

export const NETWORKS: NetworkConfig[] = [
  {
    id: 'devnet',
    label: 'Devnet',
    node: 'http://localhost:40403',
    explore: 'http://localhost:40403',
    faucet: null,
    writable: true,
  },
  {
    id: 'testnet',
    label: 'Testnet',
    node: testnetNode,
    explore: testnetExplore,
    faucet: import.meta.env.VITE_RHOLO_FAUCET || `${testnetNode}/api/faucet`,
    writable: true,
  },
]

export const DEFAULT_NETWORK = import.meta.env.VITE_RHOLO_NETWORK === 'devnet' ? 'devnet' : 'testnet'
export const MAINNET_DISABLED_REASON = 'no live rhovision rholo mainnet exists'
