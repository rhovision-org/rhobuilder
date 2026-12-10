import type { NetworkConfig } from '../config'
import { balanceTerm } from './rev'

export interface FaucetState {
  state:
    | 'idle'
    | 'requesting'
    | 'accepted'
    | 'waiting'
    | 'funded'
    | 'timeout'
    | 'rate_limited'
    | 'refused'
    | 'cancelled'
  deployId?: string
  amount?: number
  drops?: number
  retryAfter?: number
  error?: string
}

type FetchLike = typeof fetch

function exprValue(expr: unknown): unknown {
  if (expr == null) return null
  if (typeof expr !== 'object') return expr
  const record = expr as Record<string, unknown>
  if ('ExprInt' in record) {
    const value = record.ExprInt
    return typeof value === 'object' && value && 'data' in value
      ? Number((value as { data?: unknown }).data)
      : Number(value)
  }
  if ('ExprString' in record) {
    const value = record.ExprString
    return typeof value === 'object' && value && 'data' in value
      ? String((value as { data?: unknown }).data)
      : String(value)
  }
  return null
}

export async function readBalance(
  network: NetworkConfig,
  address: string,
  fetchImpl: FetchLike = fetch,
  signal?: AbortSignal,
): Promise<number> {
  const response = await fetchImpl(`${network.explore.replace(/\/+$/, '')}/api/explore-deploy`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(balanceTerm(address)),
    signal,
  })
  const data = await response.json().catch(() => ({}))
  const value = exprValue((data as { expr?: unknown[] })?.expr?.[0])
  if (!Number.isFinite(value)) {
    throw new Error('the node did not answer with a REV balance')
  }
  return Number(value)
}

export async function requestFaucet(
  network: NetworkConfig,
  address: string,
  fetchImpl: FetchLike = fetch,
  signal?: AbortSignal,
): Promise<{ deployId?: string; amount?: number }> {
  if (!network.faucet) throw new Error(`${network.label} has no faucet configured`)
  const response = await fetchImpl(network.faucet, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ address }),
    signal,
  })
  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean
    error?: string
    deployId?: string
    amount?: number
    retryAfter?: number
  }
  if (!response.ok || data.ok === false) {
    const error = new Error(data.error || `faucet HTTP ${response.status}`) as Error & {
      retryAfter?: number
    }
    if (data.retryAfter) error.retryAfter = Number(data.retryAfter)
    throw error
  }
  return { deployId: data.deployId, amount: data.amount }
}

export interface FaucetFlowOptions {
  request: (signal?: AbortSignal) => Promise<{ deployId?: string; amount?: number }>
  readBalance: (signal?: AbortSignal) => Promise<number>
  baselineDrops?: number
  pollMs?: number
  timeoutMs?: number
  signal?: AbortSignal
  onState?: (state: FaucetState) => void
  now?: () => number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve()
      return
    }
    const finish = () => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }
    const onAbort = () => {
      globalThis.clearTimeout(timer)
      resolve()
    }
    const timer = globalThis.setTimeout(finish, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

// One faucet click -> accepted -> wait for the balance. A deploy id is never
// proof of funding; only an observed balance above the starting balance is.
export async function runFaucetFlow(
  options: FaucetFlowOptions,
): Promise<{ state: FaucetState['state']; drops?: number; retryAfter?: number; error?: string }> {
  const {
    request,
    readBalance,
    baselineDrops = 0,
    pollMs = 3000,
    timeoutMs = 90000,
    signal,
    onState,
    now = () => Date.now(),
    sleep = defaultSleep,
  } = options
  const emit = (state: FaucetState) => onState?.(state)
  const started = now()
  emit({ state: 'requesting' })
  let accepted: { deployId?: string; amount?: number }
  try {
    accepted = await request(signal)
  } catch (failure) {
    if (signal?.aborted) {
      emit({ state: 'cancelled' })
      return { state: 'cancelled' }
    }
    const error = failure as Error & { retryAfter?: number }
    if (Number.isFinite(error?.retryAfter)) {
      emit({ state: 'rate_limited', retryAfter: error.retryAfter })
      return { state: 'rate_limited', retryAfter: error.retryAfter }
    }
    emit({ state: 'refused', error: error?.message || 'The faucet refused the request.' })
    return { state: 'refused', error: error?.message || '' }
  }
  emit({ state: 'accepted', deployId: accepted.deployId, amount: accepted.amount })
  emit({ state: 'waiting' })
  for (;;) {
    if (signal?.aborted) {
      emit({ state: 'cancelled' })
      return { state: 'cancelled' }
    }
    if (now() - started >= timeoutMs) {
      emit({ state: 'timeout' })
      return { state: 'timeout' }
    }
    await sleep(pollMs, signal)
    if (signal?.aborted) {
      emit({ state: 'cancelled' })
      return { state: 'cancelled' }
    }
    let drops: number | undefined
    try {
      drops = await readBalance(signal)
    } catch {
      drops = undefined
    }
    if (Number.isFinite(drops) && Number(drops) > Number(baselineDrops)) {
      emit({ state: 'funded', drops })
      return { state: 'funded', drops }
    }
  }
}

export function faucetCopy(state: FaucetState): string {
  switch (state.state) {
    case 'requesting':
      return 'Requesting test REV…'
    case 'accepted':
      return state.deployId
        ? `Faucet accepted (deploy ${String(state.deployId).slice(0, 12)}…). Waiting for the balance…`
        : 'Faucet accepted. Waiting for the balance…'
    case 'waiting':
      return 'Waiting for the balance…'
    case 'funded':
      return `Funded: ${(Number(state.drops) / 100000000).toFixed(2)} REV.`
    case 'timeout':
      return 'The faucet accepted the request, but the balance has not appeared yet. Retry, or check the address later.'
    case 'rate_limited':
      return `Faucet rate-limited. Retry in ${state.retryAfter || 60}s.`
    case 'refused':
      return `Faucet refused: ${state.error || 'try again later'}`
    case 'cancelled':
      return 'Faucet request cancelled.'
    default:
      return ''
  }
}
