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
  useSyncExternalStore(_subscribe, getSnapshot) {
    return getSnapshot()
  },
}

function load() {
  let module
  const window = { __ModuleLoader__: { load: (loaded) => (module = loaded) } }
  vm.runInNewContext(SOURCE, { window, console, URL })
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
  ])
  assert.equal(slots.get('main').meta.key, 'rhobuilder')
  assert.equal(slots.get('sidebar.panellist').meta.label, 'Rhobuilder')
  assert.equal(slots.get('shell.overlay').meta.id, 'rhobuilder-provider-setup')
  assert.equal(slots.get('conversation.input.dock').meta.id, 'rhobuilder-composer-gate')
  assert.equal(slots.get('settings.section').meta.label, 'Rhobuilder settings')
  // A negative priority shadows DSH's own title (priority 0) instead of clashing with it.
  assert.ok(slots.get('settings.header').meta.priority < 0)
  assert.equal(slots.get('settings.header').component({}), 'DeepSeek Settings')
  const panels = slots.entries.filter((entry) => entry.meta.name === 'sidebar.panellist')
  const mains = slots.entries.filter((entry) => entry.meta.name === 'main')
  assert.deepEqual(panels.map((entry) => entry.meta.id).sort(), ['rhobuilder', 'rhobuilder-studio'])
  assert.deepEqual(mains.map((entry) => entry.meta.key).sort(), ['rhobuilder', 'rhobuilder-studio'])
})

test('configuration ops fill the provider namespace and endpoint', () => {
  const { configurationOps } = load().internals
  const deepseek = {
    slug: 'deepseek',
    ns: 'llm-deepseek',
    path: [],
    label: 'DeepSeek',
    ref: 'DEEPSEEK_API_KEY',
    api: 'openai-completions',
  }
  assert.deepEqual(
    JSON.parse(JSON.stringify(configurationOps(deepseek, 'https://api.deepseek.com/anthropic', ''))),
    [{ op: 'set', path: ['baseURL'], value: 'https://api.deepseek.com/anthropic' }],
  )
  const openai = {
    slug: 'openai',
    ns: 'llm-pi-ai',
    path: ['providers', 'openai'],
    label: 'OpenAI',
    ref: 'OPENAI_API_KEY',
    api: 'openai-completions',
  }
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(
        configurationOps(openai, 'https://api.openai.com/v1', '').map((op) => op.path.join('.')),
      ),
    ),
    ['providers.openai.baseURL', 'providers.openai.displayName', 'providers.openai.apiKeyEnv'],
  )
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

test('the studio panel exposes session, family, skills and provider controls', () => {
  const { StudioPanel } = load().internals
  const tree = expand(StudioPanel({ ctx: {}, sessionId: '' }))
  const words = text(tree)
  assert.match(words, /Session controls/)
  assert.match(words, /Agent family/)
  assert.match(words, /Skills/)
  assert.match(words, /Providers/)
  assert.match(words, /Connect or replace key/)
  assert.match(words, /Start session/)
  assert.match(words, /Rebranch/)
  assert.match(words, /Open dashboard/)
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
  assert.match(actions.draft, /create a design.json/)
  assert.equal(actions.submits, 1)
})

test('the dashboard exposes readiness, composer, status and CLI sections', () => {
  const dashboard = load().get('main').component
  const words = text(expand(dashboard({})))
  assert.match(words, /Workspace · no signing/)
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
  assert.match(words, /Signed, funded and live actions stay in the terminal/)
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

test('mode helpers merge live availability and fall back visibly', () => {
  const { mergeModes, effectiveDefaultMode } = load().internals
  const merged = mergeModes(
    { vibe: { label: 'Vibe coding' }, sysdev: { label: 'Rholo SysDev' } },
    { vibe: { available: true }, sysdev: { available: false, missing: ['lean'] } },
  )
  assert.equal(merged.vibe.available, true)
  assert.deepEqual(merged.sysdev.missing, ['lean'])
  assert.equal(effectiveDefaultMode('sysdev', merged), 'vibe')
  assert.equal(effectiveDefaultMode('vibe', merged), 'vibe')
  assert.equal(effectiveDefaultMode('end-to-end', merged), 'vibe')
})

test('the mode card locks SysDev and links to the manual', () => {
  const { ModePanel } = load().internals
  const tree = expand(
    ModePanel({
      modes: {
        vibe: { label: 'Vibe coding', available: true },
        sysdev: {
          label: 'Rholo SysDev',
          available: false,
          missing: ['lean', 'lake'],
          hint: 'Install Lean 4.12 and lake',
        },
      },
      mode: 'sysdev',
      onChange: () => {},
      onRecheck: () => {},
    }),
  )
  const words = text(tree)
  assert.match(words, /Rholo SysDev is locked/)
  assert.match(words, /lean, lake/)
  assert.match(words, /Install Lean 4\.12 and lake/)
  assert.match(words, /Re-check/)
  const docs = anchors(tree).find((node) => node.props.href === '/docs')
  assert.ok(docs)
  assert.equal(docs.props.target, '_blank')
  assert.match(docs.props.rel, /noopener/)
  assert.match(docs.props.rel, /noreferrer/)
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
