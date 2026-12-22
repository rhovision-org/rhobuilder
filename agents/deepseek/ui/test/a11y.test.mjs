import assert from 'node:assert/strict'
import test from 'node:test'

import { loadClient } from './harness.mjs'

function dialogDocument() {
  const listeners = new Map()
  return {
    activeElement: null,
    listeners,
    addEventListener(type, handler) {
      listeners.set(type, handler)
    },
    removeEventListener(type) {
      listeners.delete(type)
    },
  }
}

const PROVIDER = {
  slug: 'deepseek',
  label: 'DeepSeek',
  baseURL: 'https://api.deepseek.com',
  defaultModel: 'deepseek-chat',
  ref: 'DEEPSEEK_API_KEY',
}

function setupProps(overrides = {}) {
  return {
    providers: [PROVIDER],
    provider: PROVIDER,
    keyValue: '',
    keyConfigured: false,
    endpoint: PROVIDER.baseURL,
    customEndpoint: false,
    model: PROVIDER.defaultModel,
    busy: false,
    error: '',
    notice: '',
    title: 'Connect a model provider',
    sections: ['provider'],
    probeError: '',
    describeError: '',
    wallet: null,
    focus: 'provider',
    onProvider() {},
    onKey() {},
    onEndpoint() {},
    onToggleEndpoint() {},
    onModel() {},
    onSubmit() {},
    onClose() {},
    onRetry() {},
    onSkip() {},
    onSkipWallet() {},
    onWalletChanged() {},
    ...overrides,
  }
}

test('the setup dialog traps Tab, closes on Escape and restores focus', async () => {
  const document = dialogDocument()
  let returned = false
  const client = loadClient({ document })
  const page = client.document
  const previous = { focus: () => { returned = true } }
  page.activeElement = previous
  let closed = 0
  const root = client.render(
    client.internals.SetupDialog,
    setupProps({ onClose: () => { closed += 1 } }),
  )
  const dialog = root.find((node) => node.props?.role === 'dialog')
  assert.ok(dialog)
  assert.notEqual(page.activeElement, null)
  assert.notEqual(page.activeElement, previous)
  const first = page.activeElement
  document.listeners.get('keydown')({
    key: 'Tab',
    shiftKey: false,
    preventDefault() {},
  })
  assert.notEqual(page.activeElement, first)
  document.listeners.get('keydown')({
    key: 'Escape',
    preventDefault() {},
  })
  assert.equal(closed, 1)
  root.unmount()
  assert.equal(returned, true)
})

test('the setup dialog leaves the keyboard alone while a DSH modal makes the app inert', () => {
  const document = dialogDocument()
  const client = loadClient({ document })
  let closed = 0
  let prevented = 0
  let inert = true
  let ref
  const element = {
    focus() {},
    querySelectorAll: () => [{ focus() {} }],
    closest: (selector) => (inert && selector === '[inert]' ? {} : null),
  }
  client.render(() => {
    ref = client.internals.useDialogFocus({ onClose: () => { closed += 1 } })
    ref.current = element
    return null
  })
  const press = (key) =>
    document.listeners.get('keydown')({ key, preventDefault() { prevented += 1 } })
  press('Tab')
  press('Escape')
  assert.deepEqual([prevented, closed], [0, 0])
  inert = false
  press('Tab')
  press('Escape')
  assert.deepEqual([prevented, closed], [2, 1])
})

test('the signed-out dialog closes on Escape through Stay signed out', () => {
  const document = dialogDocument()
  let stayed = 0
  const client = loadClient({ document })
  const root = client.render(client.internals.ConnectionNoticeView, {
    phase: 'signed-out',
    detail: '',
    config: { hosted: false },
    dismissedPhase: null,
    paste: { open: false, value: '', error: null },
    handlers: { onSignIn() {}, onStay: () => { stayed += 1 } },
  })
  assert.ok(root.find((node) => node.props?.role === 'dialog'))
  document.listeners.get('keydown')({ key: 'Escape', preventDefault() {} })
  assert.equal(stayed, 1)
})

test('wallet inputs and selects have accessible names', async () => {
  const client = loadClient({
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        configured: true,
        locked: true,
        networks: [
          { name: 'devnet', deploy: 'allowed' },
          { name: 'testnet', deploy: 'gated' },
          { name: 'mainnet', deploy: 'refused' },
        ],
      }),
    }),
  })
  const locked = client.render(client.internals.WalletCard, {
    ctx: {},
    initial: { configured: true, locked: true, networks: [] },
  })
  await locked.act(async () => {})
  const controls = locked.findAll((node) =>
    ['input', 'select', 'textarea'].includes(node.type),
  )
  assert.ok(controls.length > 0)
  for (const control of controls) {
    assert.ok(
      typeof control.props['aria-label'] === 'string' && control.props['aria-label'],
      `unnamed ${control.type}: ${JSON.stringify(control.props)}`,
    )
  }

  const empty = loadClient({
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, configured: false, locked: true, networks: [] }),
    }),
  })
  const fresh = empty.render(empty.internals.WalletCard, {
    ctx: {},
    initial: { configured: false, locked: true, networks: [] },
  })
  await fresh.act(async () => {
    fresh.button('Import wallet').props.onClick()
  })
  for (const control of fresh.findAll((node) =>
    ['input', 'select', 'textarea'].includes(node.type),
  )) {
    assert.ok(
      typeof control.props['aria-label'] === 'string' && control.props['aria-label'],
      `unnamed import ${control.type}: ${JSON.stringify(control.props)}`,
    )
  }
  await fresh.act(async () => {
    fresh.button('Create wallet').props.onClick()
  })
  for (const control of fresh.findAll((node) =>
    ['input', 'select', 'textarea'].includes(node.type),
  )) {
    assert.ok(
      typeof control.props['aria-label'] === 'string' && control.props['aria-label'],
      `unnamed create ${control.type}: ${JSON.stringify(control.props)}`,
    )
  }
})

test('the collapsed footer status differs by shape as well as colour', () => {
  const client = loadClient()
  const shapes = ['ok', 'warn', 'fail', 'neutral'].map((tone) =>
    JSON.stringify(client.internals.sidebarDotStyle(tone)),
  )
  assert.equal(new Set(shapes).size, 4)
})

test('long identifiers opt into wrapping', () => {
  const client = loadClient()
  const card = client.render(client.internals.NetworkCard, {
    name: 'testnet',
    profile: {
      status: 'gated',
      deploy: 'gated',
      networkId: 'testnet-c21611d1de2d748',
      roots: {},
    },
  })
  const text = card.find((node) =>
    String(node.children?.join?.('') ?? '').includes('networkId'),
  )
  assert.ok(text)
  assert.equal(text.props.style.overflowWrap, 'anywhere')
})

test('async setup errors are announced', () => {
  const client = loadClient()
  const root = client.render(
    client.internals.SetupDialog,
    setupProps({ error: 'the key was refused' }),
  )
  assert.ok(
    root.find(
      (node) =>
        node.props?.role === 'alert' &&
        String(node.children?.join?.('') ?? '').includes('the key was refused'),
    ),
  )
})
