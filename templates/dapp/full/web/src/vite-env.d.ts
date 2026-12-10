/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_RHOLO_NODE?: string
  readonly VITE_RHOLO_EXPLORE?: string
  readonly VITE_RHOLO_FAUCET?: string
  readonly VITE_RHOLO_NETWORK?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
