import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const SOURCE = readFileSync(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8')

const React = {
  createElement(type, props, ...children) {
    return { type, props: props ?? {}, children: children.flat(Infinity) }
  },
  useState(initial) {
    return [initial, () => {}]
  },
  useEffect() {},
  useMemo(factory) {
    return factory()
  },
  useRef(initial) {
    return { current: initial }
  },
  useSyncExternalStore(_subscribe, getSnapshot) {
    return getSnapshot()
  },
}

function load(extra = {}) {
  let module
  const window = { __ModuleLoader__: { load: (loaded) => (module = loaded) } }
  vm.runInNewContext(SOURCE, { window, console, URL, ...extra })
  assert.equal(module.id, 'rhobuilder-dsh-ui')
  const slots = new Map()
  const entries = []
  const ctx = {
    slots: {
      inject(_name, register) {
        register()
      },
      register(meta, component) {
        slots.set(meta.name, { meta, component })
        entries.push({ meta, component })
        return meta
      },
    },
  }
  const applied = module.factory(() => React)
  applied.apply(ctx)
  slots.internals = applied.internals
  slots.entries = entries
  return slots
}

function expand(node) {
  if (typeof node === 'function') return expand(node({}))
  if (Array.isArray(node)) return node.map(expand)
  if (!node || typeof node !== 'object') return node
  if (typeof node.type === 'function') {
    const children = node.children ?? []
    return expand(
      node.type({
        ...(node.props ?? {}),
        children: children.length === 1 ? children[0] : children,
      }),
    )
  }
  return { ...node, children: (node.children ?? []).map(expand) }
}

function text(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(text).join(' ')
  if (!node || typeof node !== 'object') return ''
  return text(node.children)
}

function buttons(node, found = []) {
  if (Array.isArray(node)) {
    node.forEach((child) => buttons(child, found))
  } else if (node && typeof node === 'object') {
    if (node.type === 'button') found.push(node)
    buttons(node.children, found)
  }
  return found
}

function anchors(node, found = []) {
  if (Array.isArray(node)) {
    node.forEach((child) => anchors(child, found))
  } else if (node && typeof node === 'object') {
    if (node.type === 'a') found.push(node)
    anchors(node.children, found)
  }
  return found
}

function countNodes(node, predicate) {
  if (Array.isArray(node)) return node.reduce((total, child) => total + countNodes(child, predicate), 0)
  if (!node || typeof node !== 'object') return 0
  return (
    (predicate(node) ? 1 : 0) +
    (node.children ?? []).reduce((total, child) => total + countNodes(child, predicate), 0)
  )
}

const slice = (value, { loading = false, error = null } = {}) => ({ value, loading, error })
const READY_SLICE = slice({
  ok: true,
  status: 'ok',
  checks: [{ name: 'node', status: 'ok' }],
  setupRequired: [],
  modes: {},
})
const SETUP_SLICE = slice({
  ok: false,
  status: 'setup_required',
  checks: [
    { name: 'node', status: 'ok' },
    { name: 'lean', status: 'setup' },
  ],
  setupRequired: ['lean', 'docker'],
  modes: {},
})
const CATALOG_SLICE = slice({
  defaults: { mode: 'vibe' },
  lastMode: 'sysdev',
  modes: {
    vibe: { label: 'Vibe coding', available: true },
    sysdev: { label: 'Rholo SysDev', available: true },
  },
})
const LOCKED_CATALOG_SLICE = slice({
  defaults: { mode: 'vibe' },
  lastMode: 'sysdev',
  modes: {
    vibe: { label: 'Vibe coding', available: true },
    sysdev: {
      label: 'Rholo SysDev',
      available: false,
      missing: ['lean', 'lake'],
      hint: 'Install Lean 4.12 and lake',
    },
  },
})
const SUMMARY_SLICE = slice({
  networks: {
    devnet: { status: 'local', deploy: 'local' },
    testnet: { status: 'gated', deploy: 'gated' },
    mainnet: { status: 'refused', deploy: 'refused' },
  },
})

test('registers the rhobuilder surface', () => {
  const slots = load()
  assert.deepEqual([...slots.keys()], [
    'shell.overlay',
    'shell.quota-notice',
    'conversation.input.dock',
    'conversation.hero.frame',
    'conversation.hero.options',
    'settings.header',
    'sidebar.brand.mark',
    'sidebar.brand.name',
    'sidebar.panellist',
    'main',
    'settings.section',
    'sidebar.panellist.actions',
    'sidebar.footer.action',
    'sidebar.session.action',
  ])
  assert.equal(slots.get('main').meta.key, 'rhobuilder')
  assert.equal(slots.get('sidebar.panellist').meta.label, 'Rhobuilder')
  const overlays = slots.entries.filter((entry) => entry.meta.name === 'shell.overlay')
  assert.deepEqual(
    overlays.map((entry) => entry.meta.id),
    ['rhobuilder-preview-notice-link', 'rhobuilder-provider-setup', 'rhobuilder-connection'],
  )
  assert.equal(slots.get('conversation.input.dock').meta.id, 'rhobuilder-composer-gate')
  assert.equal(slots.get('settings.section').meta.label, 'Rhobuilder settings')
  // A negative priority shadows DSH's own title (priority 0) instead of clashing with it.
  assert.ok(slots.get('settings.header').meta.priority < 0)
  assert.equal(slots.get('settings.header').component({}), 'DeepSeek Settings')
  assert.equal(slots.get('sidebar.panellist.actions').meta.id, 'rhobuilder-more')
  assert.equal(slots.get('sidebar.panellist.actions').meta.order, 100)
  assert.equal(slots.get('sidebar.footer.action').meta.id, 'rhobuilder-status')
  assert.equal(slots.get('sidebar.footer.action').meta.order, 100)
  assert.equal(slots.get('sidebar.session.action').meta.id, 'rhobuilder-mode')
  assert.ok(!('priority' in slots.get('sidebar.panellist.actions').meta))
  assert.ok(!('priority' in slots.get('sidebar.footer.action').meta))
  assert.ok(!('priority' in slots.get('sidebar.session.action').meta))
  const panels = slots.entries.filter((entry) => entry.meta.name === 'sidebar.panellist')
  const mains = slots.entries.filter((entry) => entry.meta.name === 'main')
  assert.deepEqual(panels.map((entry) => entry.meta.id).sort(), ['rhobuilder', 'rhobuilder-studio'])
  assert.deepEqual(mains.map((entry) => entry.meta.key).sort(), ['rhobuilder', 'rhobuilder-studio'])
})

test('configuration ops bind the DeepSeek key without flattening its model catalog', () => {
  const { configurationOps } = load().internals
  const deepseek = {
    slug: 'deepseek',
    ns: 'llm-deepseek',
    path: [],
    label: 'DeepSeek',
    ref: 'DEEPSEEK_API_KEY',
    api: 'openai-completions',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
  }
  const ops = JSON.parse(
    JSON.stringify(configurationOps(deepseek, 'https://api.deepseek.com/anthropic', '')),
  )
  assert.deepEqual(
    ops.map((op) => op.path.join('.')),
    ['baseURL', 'apiKeyEnv'],
  )
  assert.equal(ops[1].value, 'DEEPSEEK_API_KEY')

  const detailed = [{ id: 'deepseek-flash', name: 'DeepSeek Flash' }]
  const withModels = configurationOps(
    { ...deepseek, models: detailed },
    'https://api.deepseek.com/anthropic',
    '',
  )
  assert.deepEqual(JSON.parse(JSON.stringify(withModels.at(-1))), {
    op: 'set',
    path: ['models'],
    value: detailed,
  })
})

test('configuration ops write the pi-ai api and declared models', () => {
  const { configurationOps } = load().internals
  const openai = {
    slug: 'openai',
    ns: 'llm-pi-ai',
    path: ['providers', 'openai'],
    label: 'OpenAI',
    ref: 'OPENAI_API_KEY',
    api: 'openai-completions',
    models: ['gpt-5.5', 'gpt-5.5-pro'],
  }
  const ops = JSON.parse(
    JSON.stringify(configurationOps(openai, 'https://api.openai.com/v1', '')),
  )
  assert.deepEqual(
    ops.map((op) => op.path.join('.')),
    [
      'providers.openai.baseURL',
      'providers.openai.displayName',
      'providers.openai.apiKeyEnv',
      'providers.openai.api',
      'providers.openai.models',
    ],
  )
  assert.equal(ops[3].value, 'openai-completions')
  assert.deepEqual(ops[4].value, [{ id: 'gpt-5.5' }, { id: 'gpt-5.5-pro' }])
})

test('configuration ops keep the custom gateway model id', () => {
  const { configurationOps } = load().internals
  const custom = {
    slug: 'custom',
    ns: 'llm-pi-ai',
    path: ['providers', 'rhobuilder-gateway'],
    label: 'Custom gateway',
    ref: 'RHOBUILDER_DSH_API_KEY',
    api: 'openai-completions',
    models: [],
  }
  const ops = configurationOps(custom, 'https://gateway.example/v1', 'my-model')
  assert.deepEqual(JSON.parse(JSON.stringify(ops.at(-1))), {
    op: 'set',
    path: ['providers', 'rhobuilder-gateway', 'models'],
    value: [{ id: 'my-model' }],
  })
})

test('configuration ops omit a missing credential ref', () => {
  const { configurationOps } = load().internals
  const provider = {
    slug: 'openai',
    ns: 'llm-pi-ai',
    path: ['providers', 'openai'],
    label: 'OpenAI',
    ref: '',
    api: 'openai-completions',
  }
  const paths = configurationOps(provider, 'https://api.openai.com/v1', '').map((op) =>
    op.path.join('.'),
  )
  assert.equal(paths.includes('providers.openai.apiKeyEnv'), false)
})

test('setup needs keeps a routable provider with a locked wallet out of first run', () => {
  const { setupNeeds } = load().internals
  const needs = setupNeeds({
    probeReady: true,
    providersCount: 6,
    modelsOk: true,
    modelGroups: 2,
    wallet: { configured: true, locked: true, incoming: false },
  })
  assert.equal(needs.open, false)
  assert.equal(needs.providerNeeded, false)
  assert.equal(needs.walletMissing, false)
  assert.equal(needs.walletLocked, true)
  assert.equal(needs.complete, true)
  assert.equal(needs.sections.length, 0)
})

test('setup needs opens for a missing model provider', () => {
  const { setupNeeds } = load().internals
  const needs = setupNeeds({
    probeReady: true,
    providersCount: 6,
    modelsOk: true,
    modelGroups: 0,
    wallet: { configured: true, locked: false, incoming: false },
  })
  assert.equal(needs.open, true)
  assert.equal(needs.providerNeeded, true)
  assert.equal(needs.walletMissing, false)
  assert.deepEqual(JSON.parse(JSON.stringify(needs.sections)), ['provider'])
  assert.match(needs.title, /Connect a model provider/)
})

test('setup needs opens for a missing wallet and keeps a wallet-only step', () => {
  const { setupNeeds } = load().internals
  const needs = setupNeeds({
    probeReady: true,
    providersCount: 6,
    modelsOk: true,
    modelGroups: 2,
    wallet: { configured: false, locked: true, incoming: false },
    focus: 'wallet',
  })
  assert.equal(needs.open, true)
  assert.equal(needs.providerNeeded, false)
  assert.equal(needs.walletMissing, true)
  assert.deepEqual(JSON.parse(JSON.stringify(needs.sections)), ['wallet'])
  assert.match(needs.title, /Set up deploy wallet/)
})

test('setup needs waits for the probe and honours a skip', () => {
  const { setupNeeds } = load().internals
  const pending = setupNeeds({
    probeReady: false,
    providersCount: 0,
    modelsOk: false,
    modelGroups: 0,
    wallet: null,
  })
  assert.equal(pending.open, false)
  const skipped = setupNeeds({
    probeReady: true,
    dismissed: true,
    providersCount: 6,
    modelsOk: true,
    modelGroups: 0,
    wallet: { configured: false },
  })
  assert.equal(skipped.open, true)
  assert.deepEqual(JSON.parse(JSON.stringify(skipped.sections)), ['wallet'])
  const walletSkipped = setupNeeds({
    probeReady: true,
    walletDismissed: true,
    providersCount: 6,
    modelsOk: false,
    modelGroups: 0,
    wallet: { configured: false },
  })
  assert.deepEqual(JSON.parse(JSON.stringify(walletSkipped.sections)), ['provider'])
})

test('provider action labels and save notices name the state', () => {
  const { providerActionLabel, providerSaveNotice } = load().internals
  assert.equal(providerActionLabel({ label: 'DeepSeek' }, false), 'Connect DeepSeek')
  assert.equal(providerActionLabel({ label: 'DeepSeek' }, true), 'Save DeepSeek settings')
  assert.equal(providerActionLabel({ label: 'DeepSeek' }, true, true), 'Saving…')
  assert.match(
    providerSaveNotice({ label: 'DeepSeek' }, { storedKey: true, walletMissing: true }),
    /key was stored.*deploy wallet/,
  )
  assert.match(
    providerSaveNotice({ label: 'DeepSeek' }, { modelsOk: false }),
    /no model catalog appeared/,
  )
})

test('withTimeout rejects a hung probe and clears its timer on success', async () => {
  const { withTimeout } = load().internals
  const timers = {
    setTimeout: (fn) => {
      fn()
      return 1
    },
    clearTimeout: () => {},
  }
  await assert.rejects(
    withTimeout(new Promise(() => {}), 8000, 'the model catalog', timers),
    /model catalog did not answer/,
  )
  let cleared = 0
  const value = await withTimeout(Promise.resolve('ok'), 8000, 'probe', {
    setTimeout: () => 2,
    clearTimeout: () => {
      cleared += 1
    },
  })
  assert.equal(value, 'ok')
  assert.equal(cleared, 1)
})

test('withTimeout default timers keep the window receiver', async () => {
  // Chrome/Firefox timer functions throw "Illegal invocation" when called as
  // a method of an arbitrary object. The old default `{ setTimeout,
  // clearTimeout }` timer bag did exactly that, so provider declarations
  // failed to load in the browser even though Node's plain functions passed
  // the tests. The default path must call through `globalThis`.
  const receiverSensitive = (fn) =>
    function (...args) {
      if (!this || !('console' in this)) throw new TypeError('Illegal invocation')
      return fn(...args)
    }
  const { withTimeout } = load({
    setTimeout: receiverSensitive(globalThis.setTimeout),
    clearTimeout: receiverSensitive(globalThis.clearTimeout),
  }).internals
  const value = await withTimeout(Promise.resolve('ok'), 8000, 'probe')
  assert.equal(value, 'ok')
})

test('gate reason reports a stalled catalog instead of checking forever', () => {
  const { gateReason } = load().internals
  assert.match(gateReason({ status: 'loading' }, { stalled: true }), /could not load/)
  assert.equal(gateReason({ status: 'loading' }), 'Checking model providers…')
})

test('model and session blockers name the missing prerequisite', () => {
  const { modelApplyBlocker, sessionCreateBlocker } = load().internals
  assert.match(modelApplyBlocker({ active: false }), /session first/)
  assert.match(modelApplyBlocker({ active: 's1', provider: '', model: '' }), /Choose a model/)
  assert.equal(modelApplyBlocker({ active: 's1', provider: 'p', model: 'm' }), undefined)
  assert.match(sessionCreateBlocker({}), /does not expose session creation/)
  assert.equal(sessionCreateBlocker({ remote: { session: { create() {} } } }), undefined)
})

test('the setup dialog renders a wallet-only step with skip', () => {
  const { SetupDialog } = load().internals
  const node = expand(
    SetupDialog({
      ctx: {},
      providers: [],
      provider: undefined,
      keyValue: '',
      keyConfigured: false,
      endpoint: '',
      customEndpoint: false,
      model: '',
      busy: false,
      notice: 'Provider saved.',
      title: 'Set up deploy wallet',
      subtitle: 'Chat works without a wallet.',
      sections: ['wallet'],
      wallet: { configured: false, locked: true, incoming: false },
      walletMissing: true,
      onSkipWallet: () => {},
    }),
  )
  const words = text(node)
  assert.match(words, /Set up deploy wallet/)
  assert.match(words, /Skip wallet for now/)
  assert.match(words, /Chat works without a wallet/)
  assert.equal(
    buttons(node).some((item) => /Skip wallet for now/.test(text(item))),
    true,
  )
})

test('provider setup can open on the wallet step and resets on close', () => {
  const { openProviderSetup, closeProviderSetup, useProviderSetupFocus } = load().internals
  openProviderSetup({ focus: 'wallet' })
  assert.equal(useProviderSetupFocus(), 'wallet')
  closeProviderSetup()
  assert.equal(useProviderSetupFocus(), 'provider')
})

test('copyText uses the clipboard and reports failure', async () => {
  const good = load({
    navigator: { clipboard: { writeText: async () => {} } },
  }).internals
  assert.equal(await good.copyText('hello'), true)
  const denied = load({
    navigator: {
      clipboard: {
        writeText: async () => {
          throw new Error('denied')
        },
      },
    },
  }).internals
  assert.equal(await denied.copyText('hello'), false)
})

test('copyText falls back to a temporary textarea and execCommand', async () => {
  const body = {
    children: [],
    appendChild(child) {
      child.parentNode = this
      this.children.push(child)
    },
    removeChild(child) {
      this.children = this.children.filter((item) => item !== child)
      child.parentNode = null
    },
  }
  const calls = []
  const document = {
    body,
    createElement() {
      return { style: {}, setAttribute() {}, select() {}, parentNode: null }
    },
    execCommand(command) {
      calls.push(command)
      return true
    },
  }
  const { copyText } = load({ document }).internals
  assert.equal(await copyText('fallback'), true)
  assert.deepEqual(calls, ['copy'])
  assert.equal(body.children.length, 0)
})

test('copyText reports failure when neither copy path exists', async () => {
  const { copyText } = load().internals
  assert.equal(await copyText('nothing'), false)
})

test('credential badges and empty states do not lie after a failure', () => {
  const { credentialBadge, emptyStateCopy } = load().internals
  assert.deepEqual(JSON.parse(JSON.stringify(credentialBadge(false, 'offline'))), {
    tone: 'warn',
    label: 'Key status unavailable',
  })
  assert.deepEqual(JSON.parse(JSON.stringify(credentialBadge(true, ''))), {
    tone: 'ok',
    label: 'Key stored',
  })
  assert.equal(
    emptyStateCopy({ error: 'offline', count: 0, message: 'none installed' }),
    undefined,
  )
  assert.equal(emptyStateCopy({ count: 0, message: 'none installed' }), 'none installed')
  assert.equal(emptyStateCopy({ count: 2, message: 'none installed' }), undefined)
})

test('validEndpoint refuses credentials and query strings', () => {
  const { validEndpoint } = load().internals
  assert.equal(validEndpoint('https://api.example.com/v1'), true)
  assert.equal(validEndpoint('http://127.0.0.1:8080'), true)
  assert.equal(validEndpoint('https://user:pass@example.com'), false)
  assert.equal(validEndpoint('https://example.com?x=1'), false)
  assert.equal(validEndpoint('ftp://example.com'), false)
})

test('the composer gate blocks until a model is routable', () => {
  const { gateReason, defaultSelection } = load().internals
  assert.match(gateReason(undefined), /Checking/)
  assert.match(gateReason({ status: 'ready', routable: false, groups: [] }), /No model provider/)
  assert.equal(gateReason({ status: 'ready', routable: true, groups: [] }), undefined)
  assert.match(gateReason({ status: 'ready', routable: false, groups: [{ models: [{}] }] }), /Choose a model/)
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        defaultSelection({
          status: 'ready',
          routable: false,
          groups: [{ id: 'openai', models: [{ id: 'gpt-5.5' }] }],
        }),
      ),
    ),
    { provider: 'openai', model: 'gpt-5.5' },
  )
})

test('health outcomes classify into the connection states', () => {
  const { classifyHealth } = load().internals
  assert.equal(classifyHealth(200).phase, 'connected')
  assert.equal(classifyHealth(401).phase, 'signed-out')
  assert.equal(classifyHealth(403).phase, 'signed-out')
  assert.equal(classifyHealth(403, true, 'untrusted-origin').phase, 'refused')
  assert.equal(classifyHealth(503).phase, 'asleep')
  assert.equal(classifyHealth(503, true, 'busy').phase, 'busy')
  assert.equal(classifyHealth(500).phase, 'unreachable')
  assert.equal(classifyHealth(404).phase, 'legacy')
  assert.equal(classifyHealth(405).phase, 'legacy')
  assert.equal(classifyHealth(200, false).phase, 'offline')
})

test('the connection reason blocks the composer only for unresolved states', () => {
  const { connectionBlockReason } = load().internals
  for (const phase of ['checking', 'signed-out', 'asleep', 'busy', 'offline', 'unreachable', 'refused']) {
    assert.match(connectionBlockReason(phase), /reload|sign in|offline|unreachable|Reconnecting|refused|busy/i)
  }
  assert.equal(connectionBlockReason('idle'), undefined)
})

// @state:SM-UI-001
test('a capacity 503 is a retryable busy state, not a sign-in loop', () => {
  const { noticeCopy } = load().internals
  const busy = noticeCopy('busy', { accountUrl: '/login' })
  assert.match(busy.title, /busy/i)
  assert.equal(busy.actions.join(','), 'retry')
  assert.doesNotMatch(busy.body, /sign in again/i)
})

test('the notice surface uses a modal only for signed-out and asleep', () => {
  const { noticeSurface } = load().internals
  assert.equal(noticeSurface('idle'), 'hidden')
  assert.equal(noticeSurface('signed-out'), 'modal')
  assert.equal(noticeSurface('signed-out', 'signed-out'), 'banner')
  assert.equal(noticeSurface('asleep'), 'modal')
  assert.equal(noticeSurface('asleep', 'asleep'), 'banner')
  for (const phase of ['checking', 'offline', 'unreachable', 'refused']) {
    assert.equal(noticeSurface(phase), 'banner')
  }
})

test('session-card copy is honest about local, hosted and idle studios', () => {
  const { sessionCardCopy } = load().internals
  const local = sessionCardCopy({ hosted: false })
  assert.match(local.title, /runs on this machine/)
  assert.equal(local.accountUrl, undefined)

  const hosted = sessionCardCopy({ hosted: true })
  assert.match(hosted.title, /hosted studio/)
  assert.match(hosted.body, /saved/)

  const idle = sessionCardCopy({
    hosted: true,
    idleMinutes: 30,
    accountUrl: 'https://build.example/',
  })
  assert.match(idle.title, /about 30 minutes/)
  assert.equal(idle.accountUrl, 'https://build.example/')

  const unsafe = sessionCardCopy({ hosted: true, accountUrl: 'javascript:alert(1)' })
  assert.equal(unsafe.accountUrl, undefined)
})

test('the signed-out modal always offers Sign in again, even locally', () => {
  const slots = load()
  const internals = slots.internals
  internals.setStudioNoticePhase('signed-out')
  const overlay = slots.entries.filter((entry) => entry.meta.name === 'shell.overlay').at(-1)
  assert.equal(overlay.meta.id, 'rhobuilder-connection')
  const tree = expand(overlay.component({}))
  const copy = text(tree)
  assert.match(copy, /Signed out/)
  assert.match(copy, /saved/)
  assert.doesNotMatch(copy, /gateway\/internal|NetworkError/)
  assert.ok(countNodes(tree, (node) => node.props?.role === 'dialog') >= 1)
  assert.ok(buttons(tree).some((button) => text(button) === 'Sign in again'))
  assert.ok(buttons(tree).some((button) => text(button) === 'Stay signed out'))
  assert.ok(!buttons(tree).some((button) => text(button) === 'Reload'))
  assert.ok(!buttons(tree).some((button) => text(button) === 'Dismiss'))
})

test('the local Sign in again step asks for the launcher link', () => {
  const { ConnectionNoticeView } = load().internals
  const tree = expand(
    ConnectionNoticeView({
      phase: 'signed-out',
      detail: 'user',
      config: {},
      dismissedPhase: null,
      paste: { open: true, value: '', error: 'That link has no sign-in token.' },
      handlers: {},
    }),
  )
  const copy = text(tree)
  assert.match(copy, /Paste the sign-in link/)
  assert.match(copy, /not stored/)
  assert.match(copy, /That link has no sign-in token/)
  const inputs = []
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node || typeof node !== 'object') return
    if (node.type === 'input') inputs.push(node)
    walk(node.children)
  }
  walk(tree)
  assert.equal(inputs.length, 1)
  assert.equal(inputs[0].props.type, 'password')
  assert.ok(buttons(tree).some((button) => text(button) === 'Open link'))
})

test('a signed-out banner keeps Sign in again and has no modal scrim', () => {
  const { ConnectionNoticeView } = load().internals
  const tree = expand(
    ConnectionNoticeView({
      phase: 'signed-out',
      detail: 'user',
      config: {},
      dismissedPhase: 'signed-out',
      paste: { open: false, value: '', error: null },
      handlers: {},
    }),
  )
  assert.ok(countNodes(tree, (node) => node.props?.role === 'status') >= 1)
  assert.equal(countNodes(tree, (node) => node.props?.role === 'dialog'), 0)
  assert.ok(buttons(tree).some((button) => text(button) === 'Sign in again'))
})

test('transient states render banners, not modals', () => {
  const { ConnectionNoticeView } = load().internals
  for (const phase of ['checking', 'offline', 'unreachable', 'refused']) {
    const tree = expand(
      ConnectionNoticeView({
        phase,
        config: {},
        dismissedPhase: null,
        paste: { open: false, value: '', error: null },
        handlers: {},
      }),
    )
    assert.ok(countNodes(tree, (node) => node.props?.role === 'status') >= 1, phase)
    assert.equal(countNodes(tree, (node) => node.props?.role === 'dialog'), 0, phase)
  }
})

test('the asleep modal uses the hosted idle window and account link', () => {
  const { ConnectionNoticeView } = load().internals
  const tree = expand(
    ConnectionNoticeView({
      phase: 'asleep',
      config: { hosted: true, idleMinutes: 30, accountUrl: 'https://build.example/' },
      dismissedPhase: null,
      paste: { open: false, value: '', error: null },
      handlers: {},
    }),
  )
  const copy = text(tree)
  assert.match(copy, /about 30 minutes/)
  assert.match(copy, /Sign in again/)
  assert.doesNotMatch(copy, /gateway\/internal|NetworkError/)
  assert.ok(anchors(tree).some((anchor) => anchor.props.href === 'https://build.example/'))
})

test('launch links must be same-origin and carry one token', () => {
  const { validateLaunchLink } = load().internals
  const origin = 'http://127.0.0.1:3080'
  assert.equal(validateLaunchLink('  http://127.0.0.1:3080/?token=abc  ', origin).ok, true)
  assert.equal(validateLaunchLink('http://127.0.0.1:80/?token=abc', 'http://127.0.0.1').ok, true)
  assert.match(validateLaunchLink('http://localhost:3080/?token=abc', origin).error, /this studio/)
  assert.match(validateLaunchLink('http://localhost:3099/?token=abc', origin).error, /this studio/)
  assert.match(validateLaunchLink('https://evil.example/?token=abc', origin).error, /different|this studio/)
  assert.match(validateLaunchLink('http://127.0.0.1:3080/', origin).error, /token/)
  assert.match(validateLaunchLink('http://127.0.0.1:3080/?token=', origin).error, /token/)
  assert.match(
    validateLaunchLink('http://127.0.0.1:3080/?token=a&token=b', origin).error,
    /token/,
  )
  assert.match(
    validateLaunchLink('http://user:pass@127.0.0.1:3080/?token=abc', origin).error,
    /credentials/,
  )
  assert.match(validateLaunchLink('javascript:alert(1)', origin).error, /http/)
  assert.match(validateLaunchLink('not a link', origin).error, /full/)
  assert.match(validateLaunchLink('', origin).error, /Paste/)
})

test('requestSignOut negotiates JSON and never throws', async () => {
  const { requestSignOut } = load().internals
  const calls = []
  const success = await requestSignOut(async (url, options) => {
    calls.push({ url, options })
    return {
      status: 200,
      ok: true,
      redirected: false,
      json: async () => ({ schema: 'rhobuilder.session/v1', ok: true, signedOut: true }),
    }
  })
  assert.equal(success.ok, true)
  assert.equal(calls[0].url, '/rhobuilder/api/session/sign-out')
  assert.equal(calls[0].options.method, 'POST')
  assert.equal(calls[0].options.credentials, 'same-origin')
  assert.equal(calls[0].options.headers.accept, 'application/json')

  const redirect = await requestSignOut(async () => ({
    status: 200,
    ok: true,
    redirected: true,
    json: async () => {
      throw new Error('html')
    },
  }))
  assert.equal(redirect.ok, true)

  const refused = await requestSignOut(async () => ({
    status: 403,
    ok: false,
    redirected: false,
  }))
  assert.equal(refused.ok, false)
  assert.match(refused.error, /refused/)

  const failed = await requestSignOut(async () => {
    throw new Error('offline')
  })
  assert.equal(failed.ok, false)
  assert.match(failed.error, /Check the connection/)
})

test('a user sign-out is distinct from an expired session', () => {
  const internals = load().internals
  internals.noteUserSignOut({ hosted: false })
  assert.equal(internals.studioNoticeSnapshot().phase, 'signed-out')
  assert.equal(internals.studioNoticeSnapshot().detail, 'user')
  assert.equal(internals.studioNoticeSnapshot().dismissedPhase, null)
  assert.match(
    internals.noticeCopy('signed-out', {}, 'user').body,
    /You signed out of this browser/,
  )
  assert.match(
    internals.noticeCopy('signed-out', {}, 'expired').body,
    /session ended/,
  )
})

test('the settings session card offers a browser sign-out form', () => {
  const slots = load()
  const about = load().internals.About
  const tree = expand(about({}))
  const forms = []
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (!node || typeof node !== 'object') return
    if (node.type === 'form') forms.push(node)
    walk(node.children)
  }
  walk(tree)
  assert.ok(forms.length >= 1)
  const form = forms.find((item) => item.props.action === '/rhobuilder/api/session/sign-out')
  assert.ok(form)
  assert.equal(form.props.method, 'post')
  assert.ok(buttons(form).some((button) => text(button) === 'Sign out of this browser'))
  assert.ok(slots.internals.sessionCardCopy({ hosted: false }).title)
})

test('the studio panel exposes session, family, skills and provider controls', () => {
  const { StudioPanel } = load().internals
  const tree = expand(StudioPanel({ ctx: {}, sessionId: '' }))
  const words = text(tree)
  assert.match(words, /Session controls/)
  assert.match(words, /Choose how you work/)
  assert.match(words, /Advanced — agent family and skill pack/)
  assert.match(words, /Skill pack/)
  assert.match(words, /Providers/)
  assert.match(words, /Connect or replace key/)
  assert.match(words, /Start session/)
  assert.match(words, /Open dashboard/)
})

test('the deploy wallet card offers local create and import', () => {
  const { WalletCard } = load().internals
  const tree = expand(WalletCard({ ctx: {}, compact: true }))
  const words = text(tree)
  assert.match(words, /Deploy wallet/)
  assert.match(words, /Create wallet/)
  assert.match(words, /Import wallet/)
  assert.match(words, /encrypted/)
  assert.match(words, /password is held only in this session|never written/i)
})

test('the wallet card offers the gateway sign-in key before a second wallet', () => {
  const { WalletCard } = load().internals
  const tree = expand(
    WalletCard({
      ctx: {},
      compact: true,
      initial: {
        configured: false,
        locked: true,
        incoming: true,
        tenant: { address: '1111tenant', network: 'testnet' },
      },
    }),
  )
  const words = text(tree)
  assert.match(words, /Signed in as 1111tenant on testnet/)
  assert.match(words, /Use the REV key you signed in with/)
  assert.match(words, /Import sign-in key/)
  assert.match(words, /encrypted copy/)
})

test('readiness rows expose fixes and provider setup', () => {
  const { Readiness } = load().internals
  const tree = expand(
    Readiness({
      readiness: {
        value: {
          ok: false,
          setupRequired: ['api-key'],
          checks: [
            {
              name: 'api-key',
              status: 'warn',
              detail: 'DEEPSEEK_API_KEY is not set',
              hint: 'Use Studio -> Providers',
            },
            { name: 'devnet', status: 'ok', detail: 'running' },
          ],
        },
        loading: false,
        refresh() {},
      },
    }),
  )
  const words = text(tree)
  assert.match(words, /Re-check/)
  assert.match(words, /Set up provider/)
  assert.match(words, /Show checks/)
  assert.match(words, /Show fix/)
  assert.match(words, /Use Studio -> Providers/)
})

test('the quota notice explains provider billing and key replacement', () => {
  const { QuotaNotice } = load().internals
  const tree = expand(
    QuotaNotice({
      matched: {
        code: 'QUOTA',
        message: 'Request quota exhausted.',
        dismiss() {},
        keepOpen() {
          return () => {}
        },
      },
    }),
  )
  const words = text(tree)
  assert.match(words, /provider account limit/)
  assert.match(words, /Request quota exhausted/)
  assert.match(words, /Connect or replace key/)
  assert.match(words, /Dismiss/)
  const { quotaSelector } = load().internals
  const quota = { code: 'QUOTA' }
  const account = { code: 'ACCOUNT_QUOTA' }
  assert.equal(quotaSelector(quota), quota)
  assert.equal(quotaSelector(account), null)
})

test('hosted copy names the per-instance key store', () => {
  const { hostedKeyCopy } = load().internals
  assert.match(hostedKeyCopy(true), /own DSH home|instance's DSH home/)
  assert.match(hostedKeyCopy(true), /not shared with other users/)
  assert.match(hostedKeyCopy(true), /0600/)
  assert.match(hostedKeyCopy(false), /Studio API never returns the key/)
  assert.doesNotMatch(hostedKeyCopy(false), /not shared with other users/)
})

test('billing links reject unsafe values and dedupe refs', () => {
  const { billingLinks, providerRefs, safeLink } = load().internals
  assert.equal(safeLink('https://platform.example.com/usage'), 'https://platform.example.com/usage')
  assert.equal(safeLink('javascript:alert(1)'), '')
  assert.equal(safeLink('https://user:pass@example.com'), '')
  assert.equal(safeLink('https://example.com/usage?token=x'), '')
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        billingLinks([
          { label: 'DeepSeek', billingURL: 'https://platform.deepseek.com/usage' },
          { label: 'Unsafe', billingURL: 'javascript:alert(1)' },
        ]),
      ),
    ),
    [{ label: 'DeepSeek', href: 'https://platform.deepseek.com/usage' }],
  )
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        providerRefs([
          { ref: 'DEEPSEEK_API_KEY' },
          { ref: 'DEEPSEEK_API_KEY' },
          { ref: 'OPENAI_API_KEY' },
        ]),
      ),
    ),
    ['DEEPSEEK_API_KEY', 'OPENAI_API_KEY', 'RHOBUILDER_DSH_API_KEY'],
  )
})

test('rhobuilder settings explains DSH-owned chrome and offers the key action', () => {
  const { About } = load().internals
  const words = text(expand(About({ ctx: {} })))
  assert.match(words, /rhobuilder settings/)
  assert.match(words, /Connect or replace key/)
  assert.match(words, /DeepSeek Harness/)
  assert.match(words, /Open configuration file/)
  assert.match(words, /Report a rhobuilder issue/)
})

test('the hero names rhobuilder, the primitive graph and the key boundary', () => {
  const hero = load().get('conversation.hero.frame').component
  const tree = expand(hero({ hero: true, children: React.createElement('div', null, 'conversation') }))
  const words = text(tree)
  assert.match(words, /rhobuilder/)
  assert.match(words, /rholo dApp studio/)
  assert.match(words, /r-cash, r-sure, r-gen, r-share and r-print/)
  assert.match(words, /never holds a key/)
  assert.match(words, /P5 devnet measured/)
  assert.match(words, /conversation/)
})

test('the hero is inert outside the blank home', () => {
  const hero = load().get('conversation.hero.frame').component
  assert.equal(hero({ hero: false, children: 'conversation' }), 'conversation')
})

test('the starters fill and submit the composer', () => {
  const starters = load().get('conversation.hero.options').component
  const actions = { draft: '', submits: 0, setDraft(value) { this.draft = value }, submit() { this.submits += 1 } }
  const tree = starters({ inputActions: actions })
  const found = buttons(tree)
  assert.equal(found.length, 4)
  found[0].props.onClick()
  assert.match(actions.draft, /design\.json/)
  assert.match(actions.draft, /my app idea/)
  assert.match(actions.draft, /one question at a time/)
  assert.doesNotMatch(actions.draft, /bookable|booking/i)
  assert.equal(actions.submits, 1)
})

test('the dashboard exposes readiness, composer, status and CLI sections', () => {
  const dashboard = load().get('main').component
  const words = text(expand(dashboard({})))
  assert.match(words, /Workspace · keys stay local/)
  assert.match(words, /Session controls/)
  assert.match(words, /Provider setup/)
  assert.match(words, /Readiness/)
  assert.match(words, /Primitive graph/)
  assert.match(words, /Design composer/)
  assert.match(words, /Save design\.json/)
  assert.match(words, /Project status/)
  assert.match(words, /Measured evidence/)
  assert.match(words, /Testnet campaign/)
  assert.match(words, /CLI handoff/)
  assert.match(words, /Signing and the live gate stay in the CLI/)
  assert.match(words, /Truthful status/)
})

test('the composer builds a valid design draft', () => {
  const { buildDesignDraft } = load().internals
  const design = buildDesignDraft({
    name: 'Bookable Service',
    slug: '',
    summary: 'Book a service.',
    uniqueValue: 'A unique panel.',
    reuse: 'rcash.account-factory',
    customId: 'panel',
    customWhy: 'No registered primitive selects a panel.',
    arms: 'select, veredict',
    leanStatus: 'proved-model',
    given: 'a guest',
    when: 'they book',
    then: 'the slot is held once',
  })
  assert.equal(design.schema, 'rhobuilder.design/v1')
  assert.equal(design.app.slug, 'bookable-service')
  assert.equal(design.app.networks.join(','), 'devnet,testnet')
  assert.ok(design.components.some((component) => component.primitive === 'rcash.account-factory'))
  const custom = design.components.find((component) => component.id === 'panel')
  assert.equal(custom.tag, 'new')
  assert.equal(custom.leanStatus, 'proved-model')
  assert.equal(custom.arms.join(','), 'select,veredict')
  assert.equal(design.acceptance[0].then, 'the slot is held once')
})

test('the design report view surfaces conflicts and owed arms', () => {
  const { designReportView } = load().internals
  const view = designReportView({
    ok: false,
    verdict: 'refuse',
    validation: { checks: [] },
    reuse: {
      checks: [],
      conflicts: [{ component: 'escrow', primitive: 'rsure.policy', detail: 'already registered' }],
      missing: [],
    },
    owed: ['panel'],
  })
  assert.equal(view.ok, false)
  assert.equal(view.verdict, 'refuse')
  assert.equal(view.conflicts.length, 1)
  assert.deepEqual(view.owed, ['panel'])
})

test('mode helpers keep the requested mode selectable when it is degraded', () => {
  const { mergeModes, effectiveDefaultMode } = load().internals
  const merged = mergeModes(
    { vibe: { label: 'Vibe coding' }, sysdev: { label: 'Rholo SysDev' } },
    { vibe: { available: true }, sysdev: { available: true, degraded: true, missing: ['lean'] } },
  )
  assert.equal(merged.vibe.available, true)
  assert.deepEqual(merged.sysdev.missing, ['lean'])
  assert.equal(effectiveDefaultMode('sysdev', merged), 'sysdev')
  assert.equal(effectiveDefaultMode('vibe', merged), 'vibe')
  assert.equal(effectiveDefaultMode('end-to-end', merged), 'vibe')
})

test('the mode card presents every mode as selectable and links to the guide', () => {
  const { ModePanel } = load().internals
  const tree = expand(
    ModePanel({
      modes: {
        vibe: { label: 'Vibe coding', available: true, order: 10, ready: true },
        sysdev: {
          label: 'Rholo SysDev',
          available: true,
          order: 20,
          degraded: true,
          missing: ['lean', 'lake'],
          hint: 'Install Lean 4.12 and lake',
        },
      },
      mode: 'sysdev',
      onChange: () => {},
      onRecheck: () => {},
      onStart: () => {},
    }),
  )
  const words = text(tree)
  assert.match(words, /Choose how you work/)
  assert.match(words, /Rholo SysDev is selectable with warnings/)
  assert.match(words, /Warnings: lean, lake/)
  assert.match(words, /Install Lean 4\.12 and lake/)
  assert.match(words, /Copy command/)
  assert.match(words, /Start session/)
  assert.match(words, /Re-check/)
  assert.doesNotMatch(words, /locked/i)
  const guide = anchors(tree).find((node) => node.props.href === '/docs/modes.html')
  assert.ok(guide)
  assert.equal(guide.props.target, '_blank')
  assert.match(guide.props.rel, /noopener/)
  assert.match(guide.props.rel, /noreferrer/)
})

test('the mode card names a stopped devnet and offers setup and copyable fixes', () => {
  const { ModePanel } = load().internals
  const tree = expand(
    ModePanel({
      modes: {
        vibe: { label: 'Vibe coding', available: true, order: 10, ready: true },
        'end-to-end': {
          label: 'End-to-end',
          available: true,
          order: 30,
          degraded: true,
          missing: ['devnet'],
          hint: 'python3 tools/devnet.py up --execute --consent local-devnet',
        },
      },
      mode: 'end-to-end',
      onChange: () => {},
      onRecheck: () => {},
      onStart: () => {},
      onSetupDevnet: () => {},
    }),
  )
  const words = text(tree)
  assert.match(words, /The local devnet is not running/)
  assert.match(words, /devnet\.py up --execute --consent local-devnet/)
  assert.doesNotMatch(words, /locked/i)
  assert.ok(buttons(tree).find((button) => text(button) === 'Copy command'))
  assert.ok(buttons(tree).find((button) => text(button).includes('Set up devnet')))
})

test('dashboard, studio and settings expose the docs button', () => {
  const slots = load()
  const { StudioPanel, About } = slots.internals
  const dashboard = text(expand(slots.get('main').component({})))
  assert.match(dashboard, /Docs/)
  const studio = text(expand(StudioPanel({ ctx: {}, sessionId: '' })))
  assert.match(studio, /Mode/)
  assert.match(studio, /Docs/)
  const about = anchors(expand(About({ ctx: {} }))).filter(
    (node) => node.props.href === '/docs',
  )
  assert.equal(about.length, 1)
  assert.equal(about[0].props.target, '_blank')
})

test('the evidence view translates the p5 record', () => {
  const { evidenceView } = load().internals
  const view = evidenceView({
    file: 'p5-devnet.json',
    value: {
      recordedAt: '2026-11-25T17:42:55Z',
      network: 'devnet',
      baseline: {
        'r-cash': { commit: '49b441d', root: 'rho:id:abc', status: 'verified', steps: 15 },
      },
      app: { slug: 'bookable-service', root: 'rho:id:app', status: 'verified', steps: 8 },
      suites: { results: [{ suite: 'root', status: 'pass' }] },
      notes: ['zero duplicate deploys'],
    },
  })
  assert.equal(view.network, 'devnet')
  assert.equal(view.apps.length, 2)
  assert.equal(view.suites[0].name, 'root')
  assert.equal(view.notes[0], 'zero duplicate deploys')
})

test('readiness status is truthful while loading and after a failure', () => {
  const { readinessStatus } = load().internals
  assert.deepEqual(JSON.parse(JSON.stringify(readinessStatus(READY_SLICE))), {
    state: 'ready',
    tone: 'ok',
    label: 'Ready',
    detail: 'Readiness checks pass.',
  })
  const loading = readinessStatus(slice({ ok: true, checks: [{}] }, { loading: true }))
  assert.equal(loading.label, 'Checking...')
  assert.equal(loading.tone, 'neutral')
  const failed = readinessStatus(slice({ ok: true, checks: [{}] }, { error: 'HTTP 401; open the harness with its token link' }))
  assert.equal(failed.label, 'Unknown')
  assert.equal(failed.tone, 'neutral')
  assert.match(failed.detail, /token link/)
  const setup = readinessStatus(SETUP_SLICE)
  assert.equal(setup.label, 'Setup required')
  assert.equal(setup.tone, 'warn')
  assert.match(setup.detail, /lean, docker/)
  assert.equal(readinessStatus(slice({ ok: false, status: 'mode_unavailable' })).label, 'Warnings')
  assert.equal(readinessStatus(slice({ ok: false, status: 'failed' })).tone, 'fail')
  assert.equal(readinessStatus(slice({ ok: false, status: 'not_run', checks: [] })).label, 'Not checked')
})

test('work mode status merges live availability and prefers the last mode', () => {
  const { workModeStatus } = load().internals
  const available = workModeStatus(CATALOG_SLICE, READY_SLICE)
  assert.equal(available.slug, 'sysdev')
  assert.equal(available.label, 'Rholo SysDev')
  assert.equal(available.degraded, false)
  const degraded = workModeStatus(LOCKED_CATALOG_SLICE, READY_SLICE)
  assert.equal(degraded.degraded, true)
  assert.equal(degraded.label, 'Rholo SysDev')
  assert.deepEqual(degraded.missing, ['lean', 'lake'])
  assert.match(degraded.detail, /Install Lean 4\.12/)
  assert.equal(workModeStatus(CATALOG_SLICE, slice({}, { loading: true })).label, 'Checking...')
  assert.equal(workModeStatus(CATALOG_SLICE, slice({}, { error: 'offline' })).label, 'Unknown')
  assert.equal(workModeStatus(slice({ modes: {} }), READY_SLICE).label, 'Unknown')
  const fallback = workModeStatus(slice({
    lastMode: 'sysdev',
    modes: { vibe: { label: 'Vibe coding', available: true } },
  }), READY_SLICE)
  assert.equal(fallback.slug, 'vibe')
  assert.equal(fallback.degraded, false)
})

test('network status summarises the three profiles', () => {
  const { networkStatus } = load().internals
  const ready = networkStatus(SUMMARY_SLICE)
  assert.equal(ready.short, 'devnet local · testnet gated')
  assert.match(ready.detail, /mainnet: refused/)
  assert.equal(networkStatus(slice({}, { loading: true })).short, 'Checking...')
  assert.equal(networkStatus(slice({}, { error: 'offline' })).short, 'Unknown')
  assert.equal(networkStatus(slice({ networks: {} })).short, 'devnet unknown · testnet unknown')
})

test('the More-menu rows carry status, targets and the docs shortcut', () => {
  const { sidebarMenuRows } = load().internals
  const rows = sidebarMenuRows({ readiness: SETUP_SLICE, catalog: CATALOG_SLICE, summary: SUMMARY_SLICE })
  assert.deepEqual(JSON.parse(JSON.stringify(rows.map((row) => row.key))), ['readiness', 'session', 'networks', 'docs'])
  assert.equal(rows[0].suffix, 'Setup required')
  assert.equal(rows[0].target, 'rhobuilder')
  assert.equal(rows[1].suffix, 'Rholo SysDev')
  assert.equal(rows[1].target, 'rhobuilder-studio')
  assert.equal(rows[2].suffix, 'devnet local · testnet gated')
  assert.equal(rows[3].href, '/docs/ui.html#sidebar-shortcuts')
  const loaded = sidebarMenuRows({
    readiness: READY_SLICE,
    catalog: CATALOG_SLICE,
    summary: SUMMARY_SLICE,
  })
  assert.equal(loaded[0].suffix, 'Ready')
})

test('the footer action shows a dot and label and opens the dashboard', () => {
  const { SidebarFooterAction } = load().internals
  const opened = []
  let refreshed = 0
  const readiness = { ...READY_SLICE, refresh: () => { refreshed += 1 } }
  const tree = SidebarFooterAction({
    wide: true,
    ctx: { layout: { selectPanel: (id) => opened.push(id) } },
    readiness,
    catalog: CATALOG_SLICE,
    summary: SUMMARY_SLICE,
  })
  assert.match(text(tree), /Ready/)
  const [button] = buttons(tree)
  assert.match(button.props['aria-label'], /Readiness: Ready/)
  assert.match(button.props['aria-label'], /Mode: Rholo SysDev/)
  assert.match(button.props['aria-label'], /Networks: devnet local/)
  button.props.onClick()
  assert.equal(refreshed, 1)
  assert.deepEqual(opened, ['rhobuilder'])
  const degraded = SidebarFooterAction({
    wide: true,
    ctx: {},
    readiness: READY_SLICE,
    catalog: LOCKED_CATALOG_SLICE,
    summary: SUMMARY_SLICE,
  })
  assert.match(text(degraded), /Ready with warnings/)
  const rail = SidebarFooterAction({
    wide: false,
    ctx: {},
    readiness: SETUP_SLICE,
    catalog: CATALOG_SLICE,
    summary: SUMMARY_SLICE,
  })
  assert.equal(text(rail).trim(), '')
  const [railButton] = buttons(rail)
  assert.match(railButton.props['aria-label'], /Setup required/)
})

test('the More-menu rows dismiss, navigate and open docs in a new tab', () => {
  const { SidebarPanellistActions } = load().internals
  const opened = []
  const fallback = []
  let dismissed = 0
  const rows = SidebarPanellistActions({
    readiness: SETUP_SLICE,
    catalog: CATALOG_SLICE,
    summary: SUMMARY_SLICE,
    onDismiss: () => { dismissed += 1 },
    onOpen: (id) => opened.push(id),
    ctx: { layout: { selectPanel: (id) => fallback.push(id) } },
  })
  assert.equal(rows.length, 4)
  const rowButtons = buttons(rows)
  assert.equal(rowButtons.length, 3)
  assert.ok(rowButtons.every((button) => button.props.role === 'menuitem'))
  rowButtons[0].props.onClick()
  rowButtons[1].props.onClick()
  rowButtons[2].props.onClick()
  assert.equal(dismissed, 3)
  assert.deepEqual(opened, ['rhobuilder', 'rhobuilder-studio', 'rhobuilder'])
  assert.deepEqual(fallback, [])
  const docs = anchors(rows).find((node) => node.props.href === '/docs/ui.html#sidebar-shortcuts')
  assert.ok(docs)
  assert.equal(docs.props.role, 'menuitem')
  assert.equal(docs.props.target, '_blank')
  assert.match(docs.props.rel, /noopener/)
  assert.match(docs.props.rel, /noreferrer/)
  docs.props.onClick()
  assert.equal(dismissed, 4)
  const withoutOwner = SidebarPanellistActions({
    readiness: READY_SLICE,
    catalog: CATALOG_SLICE,
    summary: SUMMARY_SLICE,
    ctx: { layout: { selectPanel: (id) => fallback.push(id) } },
  })
  buttons(withoutOwner)[0].props.onClick()
  assert.deepEqual(fallback, ['rhobuilder'])
})

test('the New Session control renders its child once in wide mode only', () => {
  const { SidebarSessionAction } = load().internals
  const child = { type: 'span', props: { id: 'new-session' }, children: ['New session'] }
  const opened = []
  const wide = SidebarSessionAction({
    wide: true,
    ctx: { layout: { selectPanel: (id) => opened.push(id) } },
    children: child,
    readiness: READY_SLICE,
    catalog: CATALOG_SLICE,
  })
  assert.equal(countNodes(wide, (node) => node?.props?.id === 'new-session'), 1)
  assert.match(text(wide), /Work mode: Rholo SysDev/)
  const [chip] = buttons(wide)
  chip.props.onClick()
  assert.deepEqual(opened, ['rhobuilder-studio'])
  const double = SidebarSessionAction({
    wide: true,
    ctx: {},
    children: wide,
    readiness: READY_SLICE,
    catalog: CATALOG_SLICE,
  })
  assert.equal(countNodes(double, (node) => node?.props?.id === 'new-session'), 1)
  const degraded = SidebarSessionAction({
    wide: true,
    ctx: {},
    children: child,
    readiness: READY_SLICE,
    catalog: LOCKED_CATALOG_SLICE,
  })
  assert.match(text(degraded), /Rholo SysDev · warnings/)
  assert.doesNotMatch(text(degraded), /locked/i)
  const rail = SidebarSessionAction({
    wide: false,
    ctx: {},
    children: child,
    readiness: READY_SLICE,
    catalog: CATALOG_SLICE,
  })
  assert.equal(rail, child)
})

test('the shared sidebar store coalesces one refresh into three fetches', async () => {
  const calls = []
  const payloads = {
    '/rhobuilder/api/readiness': READY_SLICE.value,
    '/rhobuilder/api/studio/catalog': CATALOG_SLICE.value,
    '/rhobuilder/api/summary': SUMMARY_SLICE.value,
  }
  const slots = load({
    fetch: async (url) => {
      calls.push(url)
      return { ok: true, json: async () => payloads[url] }
    },
  })
  const { sidebarRefresh, sidebarSnapshot } = slots.internals
  assert.equal(calls.length, 0)
  const first = sidebarRefresh()
  const second = sidebarRefresh()
  assert.equal(first, second)
  await first
  assert.equal(calls.length, 3)
  assert.deepEqual(calls.sort(), Object.keys(payloads).sort())
  const snapshot = sidebarSnapshot()
  assert.equal(snapshot.readiness.loading, false)
  assert.equal(snapshot.catalog.value.lastMode, 'sysdev')
  assert.equal(snapshot.summary.value.networks.devnet.status, 'local')
})

test('the shared sidebar store reports a signed-out failure without Ready', async () => {
  const slots = load({
    fetch: async () => ({ ok: false, status: 401, json: async () => null }),
  })
  const internals = slots.internals
  await internals.sidebarRefresh()
  const snapshot = internals.sidebarSnapshot()
  assert.match(snapshot.readiness.error, /Signed out/)
  const status = internals.readinessStatus(snapshot.readiness)
  assert.equal(status.label, 'Unknown')
  assert.match(status.detail, /Signed out/)
  assert.equal(internals.studioNoticeSnapshot().phase, 'signed-out')
})

test('the faucet flow funds only after the balance rises', async () => {
  const { runFaucetFlow, faucetCopy } = load().internals
  const states = []
  const result = await runFaucetFlow({
    request: async () => ({ deployId: 'abc123', amount: 30000000 }),
    readBalance: async () => ({ balanceDrops: 42 }),
    baselineDrops: 0,
    pollMs: 1,
    timeoutMs: 1000,
    sleep: async () => {},
    onState: (next) => states.push(next.state),
  })
  assert.equal(result.state, 'funded')
  assert.equal(result.drops, 42)
  assert.deepEqual(states, ['requesting', 'accepted', 'waiting', 'funded'])
  assert.match(faucetCopy('accepted', { deployId: 'abc123' }), /Waiting for the balance/)
  assert.match(faucetCopy('funded', { drops: 30000000 }), /0\.30 REV/)
})

test('the faucet flow reports timeout, rate limits and cancellation honestly', async () => {
  const { runFaucetFlow } = load().internals
  let clock = 0
  const timedOut = await runFaucetFlow({
    request: async () => ({ deployId: 'pending' }),
    readBalance: async () => 0,
    pollMs: 3000,
    timeoutMs: 9000,
    now: () => clock,
    sleep: async () => {
      clock += 3000
    },
    onState: () => {},
  })
  assert.equal(timedOut.state, 'timeout')

  const limited = await runFaucetFlow({
    request: async () => {
      throw Object.assign(new Error('rate limited'), { retryAfter: 30 })
    },
    readBalance: async () => 0,
    onState: () => {},
  })
  assert.equal(limited.state, 'rate_limited')
  assert.equal(limited.retryAfter, 30)

  const controller = new AbortController()
  const cancelled = await runFaucetFlow({
    request: async () => ({ deployId: 'x' }),
    readBalance: async () => 0,
    signal: controller.signal,
    sleep: async () => {
      controller.abort()
    },
    onState: () => {},
  })
  assert.equal(cancelled.state, 'cancelled')
})

test('injected wallet discovery prefers Brave and never signs', async () => {
  const {
    pickInjectedProvider,
    injectedProviderKind,
    injectedProviderLabel,
    requestInjectedAccounts,
  } = load().internals
  const brave = {
    isBraveWallet: true,
    isMetaMask: true,
    request: async () => ['0xABC'],
  }
  const metamask = { isMetaMask: true, request: async () => ['0xdef'] }
  const picked = pickInjectedProvider({ ethereum: { providers: [metamask, brave] } })
  assert.equal(picked.kind, 'brave')
  assert.equal(picked.provider, brave)
  assert.equal(injectedProviderKind(metamask), 'metamask')
  assert.equal(injectedProviderLabel('brave'), 'Brave Wallet')
  assert.equal(pickInjectedProvider({}), null)
  assert.equal(await requestInjectedAccounts(brave), '0xabc')
  await assert.rejects(
    () =>
      requestInjectedAccounts({
        request: async () => {
          throw { code: 4001 }
        },
      }),
    /rejected/,
  )
  await assert.rejects(() => requestInjectedAccounts({ request: async () => [] }), /no account/)
})

test('the injected wallet watcher registers and removes account listeners', () => {
  const { watchInjectedProvider } = load().internals
  const listeners = {}
  const provider = {
    on(name, fn) {
      listeners[name] = fn
    },
    removeListener(name, fn) {
      if (listeners[name] === fn) delete listeners[name]
    },
  }
  const accounts = []
  const chains = []
  const off = watchInjectedProvider(provider, {
    onAccountsChanged: (value) => accounts.push(value),
    onChainChanged: (value) => chains.push(value),
  })
  listeners.accountsChanged(['0x1'])
  listeners.chainChanged('0x1')
  assert.deepEqual(accounts, [['0x1']])
  assert.deepEqual(chains, ['0x1'])
  off()
  assert.equal(listeners.accountsChanged, undefined)
  assert.equal(listeners.chainChanged, undefined)
})

test('a provider failure still renders the wallet path', () => {
  const { ProvidersEmptyDialog } = load().internals
  const node = expand(
    ProvidersEmptyDialog({
      ctx: {},
      error: 'Provider declarations could not load: Illegal invocation',
      wallet: { configured: false, locked: true, networks: [], tenant: {} },
      walletMissing: true,
      onRetry() {},
      onSkipProvider() {},
      onClose() {},
      onSkipWallet() {},
      onWalletChanged() {},
    }),
  )
  const words = text(node)
  assert.match(words, /Two independent paths/)
  assert.match(words, /Provider declarations could not load/)
  assert.match(words, /Connected wallet \(read-only\)/)
  assert.match(words, /Create test wallet & get test REV/)
  assert.match(words, /read-only/i)
})

test('the provider and wallet setup paths skip independently', () => {
  const { setupNeeds } = load().internals
  const wallet = { configured: false, locked: true }
  const base = { probeReady: true, providersCount: 0, wallet }
  const providerSkipped = setupNeeds({ ...base, dismissed: true })
  assert.equal(providerSkipped.open, true)
  assert.deepEqual(Array.from(providerSkipped.sections), ['wallet'])
  const walletSkipped = setupNeeds({ ...base, walletDismissed: true })
  assert.equal(walletSkipped.open, true)
  assert.deepEqual(Array.from(walletSkipped.sections), ['provider'])
  const both = setupNeeds({ ...base, dismissed: true, walletDismissed: true })
  assert.equal(both.open, false)
  assert.deepEqual(Array.from(both.sections), [])
})

test('the keystore save path verifies the picker and reports cancellation', async () => {
  let written = ''
  const { saveKeystoreDocument } = load({
    showSaveFilePicker: async () => ({
      createWritable: async () => ({
        write: async (text) => {
          written = text
        },
        close: async () => {},
      }),
    }),
  }).internals
  const saved = await saveKeystoreDocument('{"version":3}', 'backup.json')
  assert.equal(saved.ok, true)
  assert.equal(saved.saved, true)
  assert.equal(written, '{"version":3}')

  const cancelled = load({
    showSaveFilePicker: async () => {
      throw Object.assign(new Error('cancelled'), { name: 'AbortError' })
    },
  }).internals.saveKeystoreDocument
  const cancelledResult = await cancelled('{}', 'x.json')
  assert.equal(cancelledResult.ok, false)
  assert.equal(cancelledResult.cancelled, true)

  const fallback = await load().internals.saveKeystoreDocument('{}', 'x.json')
  assert.equal(fallback.ok, false)
})

test('the preview notice link targets the feedback page and leaves other dialogs alone', () => {
  const slots = load()
  const { linkFeedbackPhrase } = slots.internals
  assert.ok(slots.entries.some((entry) => entry.meta.id === 'rhobuilder-preview-notice-link'))

  const textNode = (data) => ({
    nodeType: 3,
    data,
    splitText(at) {
      const rest = textNode(this.data.slice(at))
      this.data = this.data.slice(0, at)
      rest.replaceWith = (link) => (rest.replacedBy = link)
      this.next = rest
      return rest
    },
  })
  const page = (text) => {
    const node = textNode(text)
    return {
      node,
      querySelectorAll: (selector) =>
        selector === '[role="dialog"] p' ? [{ firstChild: node, childNodes: [node] }] : [],
      createElement: (tag) => ({ tag, style: {}, prepend(child) { this.child = child } }),
    }
  }

  const notice = page('In preview. We welcome feedback and suggestions from all developers.')
  assert.equal(linkFeedbackPhrase(notice), true)
  const link = notice.node.next.replacedBy
  assert.equal(notice.node.data, 'In preview. We ')
  assert.equal(link.child.data, 'welcome feedback and suggestions')
  assert.equal(link.child.next.data, ' from all developers.')
  assert.equal(link.href, '/docs/feedback.html')
  assert.equal(link.target, '_blank')
  assert.equal(link.rel, 'noopener noreferrer')
  assert.match(link.innerHTML, /<svg/)

  const other = page('Delete this session?')
  assert.equal(linkFeedbackPhrase(other), false)
  assert.equal(other.node.data, 'Delete this session?')
})
