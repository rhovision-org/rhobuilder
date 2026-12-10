import WalletAccess from './components/WalletAccess'

const uniqueValue = '__unique_value__'

export default function App() {
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', margin: '3rem auto', maxWidth: 720 }}>
      <h1>__app_name__</h1>
      <p>__summary__</p>
      <h2>Unique value</h2>
      <p>{uniqueValue}</p>
      <p>
        Status: <strong>Scaffold</strong>. Wallet access is read-only: it can connect MetaMask or
        Brave Wallet, derive the rholo address, read the REV balance and request test REV. The
        booking/chain write flow is not wired yet, and the extension cannot sign rholo deploys.
      </p>
      <WalletAccess />
    </main>
  )
}
