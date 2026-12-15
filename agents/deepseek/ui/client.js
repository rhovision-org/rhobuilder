// Rhobuilder browser half. Hand-written factory-CJS for the DSH 0.2 client loader.
// No ESM imports, no JSX: React comes from the shell's frozen module table.

let React

function h(type, props, ...children) {
  return React.createElement(type, props ?? null, ...children)
}

const BRAND = 'var(--rb-brand, #0f766e)'
const INK = 'var(--dsw-alias-label-primary, #1f2328)'
const LINK = 'var(--dsw-alias-link, #0f766e)'
const ERROR = 'var(--dsw-alias-label-error, #b42318)'
const WARN = 'var(--dsw-alias-state-warn-label, #9a4a00)'
const OK = 'var(--dsw-alias-state-success-primary, #0f766e)'
const MUTED = 'var(--dsw-alias-label-secondary, #5b6472)'
const BORDER = 'var(--dsw-alias-border-l1, #d8d5cc)'
const SOFT = 'var(--dsw-alias-bg-layer-1, #ffffff)'
const HOVER_BG = 'var(--dsw-alias-interactive-bg-hover, rgba(15,23,42,0.06))'
const DOCS_SHORTCUTS_URL = '/docs/ui.html#sidebar-shortcuts'

const CARD = {
  border: `1px solid ${BORDER}`,
  borderRadius: 12,
  background: 'var(--dsw-alias-bg-base, #ffffff)',
  color: 'var(--dsw-alias-label-primary, #1f2328)',
  padding: '18px 20px',
  font: '14px/1.55 system-ui, sans-serif',
}

const MUTED_TEXT = { color: MUTED, fontSize: 13 }
const WRAP_TEXT = { overflowWrap: 'anywhere', wordBreak: 'break-word' }
const CODE = {
  margin: '8px 0 0',
  padding: '10px 12px',
  borderRadius: 8,
  background: 'var(--dsw-alias-bg-layer-2, #f3f1eb)',
  color: 'var(--dsw-alias-label-primary, #1f2328)',
  font: '12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace',
  overflowX: 'auto',
  whiteSpace: 'pre-wrap',
}

const STARTERS = [
  'Interview me about my app idea, one question at a time, and write a design.json.',
  'What existing building blocks can my idea reuse?',
  'Review my project and tell me what is scaffold vs proved.',
  'Check devnet readiness and what I need to install.',
]

function Badge({ tone = 'neutral', children }) {
  const tint = (value) => `color-mix(in srgb, ${value} 12%, transparent)`
  const colours = {
    ok: [OK, tint(OK)],
    warn: [WARN, tint(WARN)],
    fail: [ERROR, tint(ERROR)],
    neutral: [MUTED, 'var(--dsw-alias-bg-layer-2, #f3f1eb)'],
  }
  const [colour, background] = colours[tone] ?? colours.neutral
  return h(
    'span',
    {
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '3px 9px',
        borderRadius: 999,
        border: `1px solid ${BORDER}`,
        background,
        color: colour,
        font: '12px/1.3 system-ui, sans-serif',
        whiteSpace: 'nowrap',
      },
    },
    children,
  )
}

function BrandMark({ size = 26 }) {
  return h('img', {
    src: '/rhobuilder-ui/rhobuilder-mark.svg',
    alt: 'rhobuilder',
    width: size,
    height: size,
    style: { display: 'block', borderRadius: Math.round(size * 0.24) },
  })
}

function Card({ title, subtitle, children, aside }) {
  return h(
    'section',
    { style: { ...CARD, margin: '0 0 14px' } },
    (title || aside) &&
      h(
        'div',
        {
          style: {
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            gap: 12,
          },
        },
        h(
          'div',
          null,
          title && h('h2', { style: { margin: 0, fontSize: 15 } }, title),
          subtitle && h('p', { style: { ...MUTED_TEXT, margin: '3px 0 0' } }, subtitle),
        ),
        aside,
      ),
    children,
  )
}

function Wordmark({ size = 30, compact = false }) {
  return h(
    'div',
    { style: { display: 'flex', alignItems: 'center', gap: 10 } },
    h('img', {
      src: '/rhobuilder-ui/rhobuilder-mark.svg',
      alt: '',
      width: size,
      height: size,
      style: { display: 'block', borderRadius: Math.round(size * 0.24) },
    }),
    h(
      'div',
      { style: { lineHeight: 1.1 } },
      h('div', { style: { fontSize: compact ? 14 : 17, fontWeight: 700, color: INK } }, 'rhobuilder'),
      !compact &&
        h(
          'div',
          { style: { fontSize: 11, color: MUTED, marginTop: 2, textTransform: 'uppercase', letterSpacing: '0.06em' } },
          'rholo dApp studio',
        ),
    ),
  )
}

function Hero({ hero, children }) {
  if (!hero) return children
  return h(
    'div',
    { style: { display: 'contents' } },
    h(
      'section',
      {
        'aria-label': 'rhobuilder',
        style: {
          ...CARD,
          maxWidth: 760,
          margin: '0 auto 18px',
          borderLeft: `4px solid ${BRAND}`,
          background: 'var(--dsw-alias-bg-layer-2, #f3f1eb)',
          color: INK,
        },
      },
      h(Wordmark, { size: 40 }),
      h(
        'p',
        { style: { margin: '14px 0 0', fontSize: 15, lineHeight: 1.55 } },
        'Design the unique part of a rhovision dApp, reuse the on-chain primitive graph, then scaffold, prove, test and plan a deploy.',
      ),
      h(
        'ol',
        { style: { margin: '10px 0 0', paddingLeft: 20, color: MUTED } },
        h('li', null, 'Design only what is genuinely new.'),
        h('li', null, 'Reuse r-cash, r-sure, r-gen, r-share and r-print by rho:id.'),
        h('li', null, 'Scaffold, prove, test and plan. You sign; this UI never holds a key.'),
      ),
      h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 13 } },
        h(Badge, { tone: 'ok' }, 'P5 devnet measured'),
        h(Badge, { tone: 'warn' }, 'P6 testnet gated'),
        h(Badge, { tone: 'neutral' }, 'Mainnet refused'),
        h(Badge, { tone: 'neutral' }, 'One launch · no mode lock-in'),
      ),
      h(
        'p',
        { style: { ...MUTED_TEXT, margin: '12px 0 0' } },
        'On first start, connect a provider in the setup dialog. Use the Studio panel for the model, permission, agent family and skills, and the Rhobuilder panel for readiness, networks, primitives and examples.',
      ),
    ),
    children,
  )
}

function Starters({ inputActions }) {
  const ready = Boolean(inputActions && inputActions.setDraft && inputActions.submit)
  return h(
    'div',
    { style: { maxWidth: 760, margin: '0 auto' } },
    h('p', { style: { ...MUTED_TEXT, margin: '0 0 6px' } }, 'Start here'),
    h(
      'div',
      { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
      STARTERS.map((text) =>
        h(
          'button',
          {
            key: text,
            type: 'button',
            disabled: !ready,
            style: {
              padding: '8px 12px',
              borderRadius: 999,
              border: `1px solid ${BORDER}`,
              background: SOFT,
              color: INK,
              cursor: ready ? 'pointer' : 'default',
              font: '13px/1.35 system-ui, sans-serif',
              textAlign: 'left',
            },
            onClick: () => {
              if (!ready) return
              inputActions.setDraft(text)
              inputActions.submit()
            },
          },
          text,
        ),
      ),
    ),
  )
}

function useApi(path, initial) {
  const [value, setValue] = React.useState(initial)
  const [error, setError] = React.useState(null)
  const [loading, setLoading] = React.useState(false)
  const [nonce, setNonce] = React.useState(0)
  React.useEffect(() => {
    let live = true
    setLoading(true)
    setError(null)
    const target = nonce === 0 ? path : `${path}${path.includes('?') ? '&' : '?'}refresh=1`
    studioFetch(target)
      .then((response) => {
        if (!response.ok) throw new Error(`The studio returned HTTP ${response.status}. Reload and try again.`)
        return response.json()
      })
      .then((data) => live && setValue(data))
      .catch((exc) => live && setError(String(exc?.message ?? exc)))
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [path, nonce])
  return { value, error, loading, refresh: () => setNonce((current) => current + 1) }
}

function statusTone(status) {
  const value = String(status ?? '')
  if (['ok', 'pass', 'verified', 'tested'].includes(value)) return 'ok'
  if (['fail', 'refused'].includes(value)) return 'fail'
  if (
    ['warn', 'setup', 'not_run', 'not-run', 'owed', 'proved-model', 'candidate'].includes(value) ||
    value.startsWith('not_run')
  ) {
    return 'warn'
  }
  return 'neutral'
}

const FIELD = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '6px 8px',
  borderRadius: 6,
  border: `1px solid ${BORDER}`,
  background: 'var(--dsw-alias-bg-base, #ffffff)',
  color: INK,
  font: '13px/1.4 system-ui, sans-serif',
}

const LABEL = { display: 'block', margin: '9px 0 0', color: MUTED, fontSize: 12 }
// DSH mounts main panels in a fixed-height box that clips overflow, so each page
// supplies its own vertical scroll area spanning the full panel.
const SCROLL_PAGE = { height: '100%', overflowY: 'auto', overscrollBehavior: 'contain' }
const GRID = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
  gap: 10,
}

function splitList(value) {
  return String(value ?? '')
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function formFromDesign(design = {}) {
  const app = design.app ?? {}
  const components = Array.isArray(design.components) ? design.components : []
  const custom = components.find((component) => component?.tag === 'new') ?? {}
  const reused = components
    .filter((component) => component?.tag !== 'new' && typeof component?.primitive === 'string')
    .map((component) => component.primitive)
    .join(', ')
  const actors = (Array.isArray(design.actors) ? design.actors : [])
    .map((actor) => `${actor?.id ?? 'user'}:${(actor?.capabilities ?? []).join(' ')}`)
    .join('\n')
  const resources = (Array.isArray(design.resources) ? design.resources : [])
    .map((resource) => `${resource?.id ?? 'state'}:${resource?.stateCell ?? ''}`)
    .join('\n')
  const conservation = (Array.isArray(design.conservation) ? design.conservation : [])
    .map((item) => `${item?.path ?? ''} | ${item?.assertion ?? ''}`)
    .join('\n')
  const concurrency = (Array.isArray(design.concurrency) ? design.concurrency : [])
    .map((item) => `${item?.risk ?? ''} | ${item?.mechanism ?? ''}`)
    .join('\n')
  const acceptance =
    (Array.isArray(design.acceptance) ? design.acceptance : []).find(
      (item) => item && typeof item === 'object',
    ) ?? {}
  return {
    name: String(app.name ?? ''),
    slug: String(app.slug ?? ''),
    summary: String(app.summary ?? ''),
    uniqueValue: String(design.uniqueValue ?? ''),
    reuse: reused || 'rcash.account-factory',
    customId: String(custom.id ?? 'unique'),
    customWhy: String(custom.whyUnique ?? ''),
    arms: (Array.isArray(custom.arms) ? custom.arms : ['act']).join(', '),
    invariants: (Array.isArray(custom.invariants) ? custom.invariants : []).join('\n'),
    leanStatus: custom.leanStatus === 'proved-model' ? 'proved-model' : 'owed',
    lean: String(custom.lean ?? 'model'),
    actors: actors || 'user:act',
    resources: resources || `${custom.id ?? 'unique'}-state:${custom.id ?? 'unique'}State`,
    conservation,
    concurrency,
    given: String(acceptance.given ?? ''),
    when: String(acceptance.when ?? ''),
    then: String(acceptance.then ?? ''),
    project: '',
  }
}

function draftForSave({ design, dirty, form }) {
  // A loaded design is posted unchanged until the author edits a visible field. Once
  // edited, the form rebuilds the draft and fields the form cannot show are dropped;
  // the composer says so rather than silently discarding them.
  return design && !dirty ? design : buildDesignDraft(form)
}

let designComposerLoad = null
let designComposerVersion = 0
let designComposerSnapshotCache = null
const designComposerListeners = new Set()

function designComposerSnapshot() {
  if (designComposerSnapshotCache === null) {
    designComposerSnapshotCache = { version: designComposerVersion, load: designComposerLoad }
  }
  return designComposerSnapshotCache
}

function subscribeDesignComposer(listener) {
  designComposerListeners.add(listener)
  return () => designComposerListeners.delete(listener)
}

function notifyDesignComposer() {
  designComposerSnapshotCache = null
  for (const listener of designComposerListeners) {
    try {
      listener()
    } catch {
      // One detached panel must not starve the rest.
    }
  }
}

function loadDesignIntoComposer(load) {
  designComposerLoad = {
    path: String(load?.path ?? ''),
    design: load?.design && typeof load.design === 'object' ? load.design : null,
  }
  designComposerVersion += 1
  notifyDesignComposer()
}

function resetDesignComposer() {
  designComposerLoad = null
  designComposerVersion += 1
  notifyDesignComposer()
}

function buildDesignDraft(form = {}) {
  const name = String(form.name ?? '').trim()
  const slug =
    String(form.slug ?? '').trim() ||
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') ||
    'new-app'
  const reusePrimitives = splitList(form.reuse ?? 'rcash.account-factory')
  const customId = String(form.customId ?? 'unique').trim() || 'unique'
  const arms = splitList(form.arms ?? 'act')
  const actors = splitList(form.actors ?? 'user:act').map((line) => {
    const [id, capabilities] = line.split(':')
    return {
      id: String(id ?? '').trim() || 'user',
      capabilities: splitList(capabilities ?? 'act')
        .flatMap((item) => String(item).split(/\s+/))
        .filter(Boolean),
    }
  })
  const resources = splitList(form.resources ?? `${customId}-state:${customId}State`).map((line) => {
    const [id, stateCell] = line.split(':')
    return {
      id: String(id ?? '').trim() || `${customId}-state`,
      owner: 'app',
      stateCell: String(stateCell ?? '').trim() || `${customId}State`,
      lifecycle: ['open', 'closed'],
    }
  })
  const components = reusePrimitives.map((primitive, index) => ({
    id: String(primitive).replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || `reuse-${index + 1}`,
    tag: 'reuse',
    primitive,
    adapter: `adapter-${index + 1}.rho`,
  }))
  const leanStatus = String(form.leanStatus ?? 'owed').trim() || 'owed'
  const custom = {
    id: customId,
    tag: 'new',
    kind: 'custom',
    whyUnique:
      String(form.customWhy ?? '').trim() ||
      'Describe the coordination this app owns instead of rebuilding a commodity primitive.',
    noRegisteredAlternative: [reusePrimitives[0] ?? 'rcash.account-factory'],
    arms,
    invariants: splitList(form.invariants ?? ''),
  }
  if (leanStatus === 'proved-model') {
    custom.leanStatus = 'proved-model'
    custom.lean = String(form.lean ?? 'model').trim() || 'model'
  } else {
    custom.leanStatus = 'owed'
  }
  components.push(custom)
  return {
    schema: 'rhobuilder.design/v1',
    app: {
      name,
      slug,
      summary: String(form.summary ?? '').trim(),
      networks: ['devnet', 'testnet'],
    },
    uniqueValue: String(form.uniqueValue ?? '').trim(),
    actors,
    resources,
    components,
    graph: { vertices: [], edges: [] },
    conservation: splitList(form.conservation ?? '').map((line) => {
      const [path, assertion] = line.split('|')
      return { path: String(path ?? '').trim(), assertion: String(assertion ?? '').trim() }
    }),
    concurrency: splitList(form.concurrency ?? '').map((line) => {
      const [risk, mechanism] = line.split('|')
      return { risk: String(risk ?? '').trim(), mechanism: String(mechanism ?? '').trim() }
    }),
    remedies: [],
    acceptance: [
      {
        id: 'a1',
        given: String(form.given ?? 'a user has access').trim(),
        when: String(form.when ?? 'they invoke the unique arm').trim(),
        then: String(form.then ?? 'the app state changes exactly once').trim(),
      },
    ],
  }
}

function designReportView(value) {
  const report = value?.report ?? value ?? {}
  if (report?.kind === 'error') {
    return {
      ok: false,
      verdict: 'error',
      error: String(report?.error?.hint ?? report?.error?.message ?? 'the design could not be checked'),
      checks: [],
      conflicts: [],
      owed: [],
      missing: [],
    }
  }
  const validation = Array.isArray(report?.validation?.checks) ? report.validation.checks : []
  const reuse = Array.isArray(report?.reuse?.checks) ? report.reuse.checks : []
  return {
    ok: report?.ok === true,
    verdict: report?.verdict ?? (report?.ok ? 'pass' : 'refuse'),
    error: null,
    checks: [...validation, ...reuse].filter((check) => check?.status !== 'ok'),
    conflicts: Array.isArray(report?.reuse?.conflicts) ? report.reuse.conflicts : [],
    owed: Array.isArray(report?.owed) ? report.owed : [],
    missing: Array.isArray(report?.reuse?.missing) ? report.reuse.missing : [],
  }
}

function DesignComposer() {
  const initial = {
    name: 'My dApp',
    slug: 'my-dapp',
    summary: 'What this app does in one sentence.',
    uniqueValue: 'The unique coordination this app owns; commodity behavior is reused.',
    reuse: 'rcash.account-factory',
    customId: 'unique',
    customWhy: 'No registered primitive performs this specific coordination.',
    arms: 'act',
    invariants: '',
    leanStatus: 'owed',
    actors: 'user:act',
    resources: 'unique-state:uniqueState',
    conservation: '',
    concurrency: '',
    given: 'a user has access',
    when: 'they invoke the unique arm',
    then: 'the app state changes exactly once',
    project: '',
  }
  const [form, setForm] = React.useState(initial)
  const [report, setReport] = React.useState(null)
  const [save, setSave] = React.useState({ state: 'idle' })
  const [plan, setPlan] = React.useState({ state: 'idle' })
  const [dirty, setDirty] = React.useState(false)
  const [loaded, setLoaded] = React.useState(null)
  const [checking, setChecking] = React.useState(false)
  const [validateError, setValidateError] = React.useState('')
  const composer = React.useSyncExternalStore(
    subscribeDesignComposer,
    designComposerSnapshot,
  )
  const appliedLoad = React.useRef(0)
  const inFlight = React.useRef('')
  const busy = checking || save.state === 'saving' || plan.state === 'loading'
  React.useEffect(() => {
    if (!composer.load || appliedLoad.current === composer.version) return
    appliedLoad.current = composer.version
    const next = formFromDesign(composer.load.design ?? {})
    const path = composer.load.path
    if (path.endsWith('/design.json') && !path.startsWith('designs/')) {
      next.project = path.slice(0, -'/design.json'.length)
    }
    setForm(next)
    setLoaded({ path, design: composer.load.design })
    setReport(null)
    setSave({ state: 'idle' })
    setPlan({ state: 'idle' })
    setDirty(false)
    setChecking(false)
    setValidateError('')
  }, [composer.version])
  React.useEffect(() => {
    if (!dirty || typeof window === 'undefined') return
    const handler = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])
  const update = (key, value) => {
    if (inFlight.current) return
    setForm({ ...form, [key]: value })
    setReport(null)
    setSave({ state: 'idle' })
    setPlan({ state: 'idle' })
    setDirty(true)
    setValidateError('')
  }
  const field = (key) => ({
    value: form[key] ?? '',
    disabled: busy,
    onChange: (event) => update(key, event.target.value),
  })
  const draft = draftForSave({ design: loaded?.design, dirty, form })
  const clear = () => {
    if (inFlight.current) return
    if (
      dirty &&
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function' &&
      !window.confirm('Discard the unsaved changes?')
    ) {
      return
    }
    setForm({ ...initial })
    setReport(null)
    setSave({ state: 'idle' })
    setPlan({ state: 'idle' })
    setDirty(false)
    setChecking(false)
    setValidateError('')
    setLoaded(null)
    resetDesignComposer()
  }
  const validate = () => {
    if (inFlight.current) return
    inFlight.current = 'validate'
    setChecking(true)
    setValidateError('')
    setReport(null)
    studioFetch('/rhobuilder/api/design-validate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(draft),
    })
      .then((response) => response.json().then((value) => ({ response, value })))
      .then(({ response, value }) => {
        if (!response.ok) throw new Error(value?.error ?? `HTTP ${response.status}`)
        setReport(value)
      })
      .catch((error) => setValidateError(String(error?.message ?? error)))
      .finally(() => {
        inFlight.current = ''
        setChecking(false)
      })
  }
  const saveDesign = (overwrite = false) => {
    if (!report?.ok || inFlight.current) return
    inFlight.current = 'save'
    setSave({ state: 'saving' })
    const payload = draftForSave({ design: loaded?.design, dirty, form })
    studioFetch('/rhobuilder/api/design-save', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        design: payload,
        project: String(form.project ?? '').trim() || undefined,
        overwrite,
      }),
    })
      .then((response) => response.json().then((value) => ({ response, value })))
      .then(({ response, value }) => {
        if (response.status === 409) {
          setSave({ state: 'exists', path: value?.path ?? '' })
          return
        }
        if (!response.ok || !value?.ok) {
          throw new Error(value?.error ?? value?.report?.error ?? `HTTP ${response.status}`)
        }
        setSave({ state: 'saved', path: value.path })
        setLoaded({ path: value.path, design: payload })
        setDirty(false)
      })
      .catch((error) => setSave({ state: 'error', message: String(error?.message ?? error) }))
      .finally(() => {
        inFlight.current = ''
      })
  }
  const planScaffold = () => {
    if (inFlight.current || save.state !== 'saved' || !save.path) return
    inFlight.current = 'plan'
    setPlan({ state: 'loading' })
    studioFetch(
      `/rhobuilder/api/scaffold-plan?designPath=${encodeURIComponent(save.path)}&template=full`,
    )
      .then((response) => response.json().then((value) => ({ response, value })))
      .then(({ response, value }) => {
        if (!response.ok || value?.ok === false) {
          throw new Error(value?.error ?? `HTTP ${response.status}`)
        }
        setPlan({ state: 'ready', value })
      })
      .catch((error) => setPlan({ state: 'error', message: String(error?.message ?? error) }))
      .finally(() => {
        inFlight.current = ''
      })
  }
  const view = report ? designReportView(report) : null
  return h(
    Card,
    {
      title: 'Design composer',
      subtitle: 'Draft the unique part, validate it against the reuse gate, and save design.json for continuity.',
    },
    loaded &&
      h(
        'p',
        { style: { ...MUTED_TEXT, margin: '8px 0 0' } },
        `Loaded ${loaded.path}. `,
        h(
          'button',
          { type: 'button', style: BUTTON, disabled: busy, onClick: clear },
          'Clear',
        ),
        dirty &&
          h(
            'span',
            { style: { color: WARN } },
            ' Editing rebuilds the draft from this form; fields it does not show, including extend components, are not preserved.',
          ),
      ),
    h('label', { style: LABEL }, 'App name', h('input', { style: FIELD, ...field('name') })),
    h('label', { style: LABEL }, 'Slug', h('input', { style: FIELD, ...field('slug') })),
    h('label', { style: LABEL }, 'Summary', h('input', { style: FIELD, ...field('summary') })),
    h('label', { style: LABEL }, 'Unique value', h('textarea', { style: FIELD, rows: 2, ...field('uniqueValue') })),
    h(
      'label',
      { style: LABEL },
      'Reuse primitives (comma separated)',
      h('input', { style: FIELD, ...field('reuse') }),
    ),
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 } },
      h('label', { style: LABEL }, 'Unique component id', h('input', { style: FIELD, ...field('customId') })),
      h('label', { style: LABEL }, 'Arms', h('input', { style: FIELD, ...field('arms') })),
      h(
        'label',
        { style: LABEL },
        'Lean status',
        h(
          'select',
          { style: FIELD, ...field('leanStatus') },
          h('option', { value: 'owed' }, 'owed'),
          h('option', { value: 'proved-model' }, 'proved-model'),
        ),
      ),
    ),
    form.leanStatus === 'proved-model' &&
      h(
        'label',
        { style: LABEL },
        'Lean declaration',
        h('input', { style: FIELD, ...field('lean') }),
      ),
    h(
      'label',
      { style: LABEL },
      'Why the unique component exists',
      h('textarea', { style: FIELD, rows: 2, ...field('customWhy') }),
    ),
    h('label', { style: LABEL }, 'Actors (id:capability, …)', h('input', { style: FIELD, ...field('actors') })),
    h(
      'label',
      { style: LABEL },
      'Acceptance: given / when / then',
      h('input', { style: FIELD, ...field('given') }),
      h('input', { style: { ...FIELD, marginTop: 6 }, ...field('when') }),
      h('input', { style: { ...FIELD, marginTop: 6 }, ...field('then') }),
    ),
    h(
      'label',
      { style: LABEL },
      'Project folder (optional; blank saves to designs/<slug>.json)',
      h('input', { style: FIELD, ...field('project') }),
    ),
    h(
      'div',
      { style: { display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center' } },
      h(
        'button',
        { type: 'button', style: BUTTON, disabled: busy, onClick: validate },
        'Validate draft',
      ),
      h(
        'button',
        {
          type: 'button',
          style: { ...BUTTON, opacity: report?.ok && !busy ? 1 : 0.5 },
          disabled: !report?.ok || busy,
          title: report?.ok
            ? 'Write the validated design to designs/<slug>.json.'
            : 'Validate the draft first; only a passing design can be saved.',
          onClick: () => saveDesign(false),
        },
        'Save design.json',
      ),
      dirty && h(Badge, { tone: 'warn' }, 'Unsaved changes'),
      h(CopyButton, {
        text: JSON.stringify(draft, null, 2),
        label: 'Copy design JSON',
      }),
      h(CopyButton, {
        text: `Review the design at ${save.path || 'designs/<slug>.json'} with rhobuilder-dapp-design and rhobuilder-primitive-reuse. Report reuse/extend/new and owed arms before proposing a scaffold.`,
        label: 'Copy review prompt',
      }),
    ),
    view &&
      h(
        'div',
        { style: { marginTop: 10 } },
        h(Badge, { tone: view.ok ? 'ok' : 'fail' }, view.ok ? 'Design valid' : `Design ${view.verdict}`),
        view.error && h('p', { style: { color: ERROR } }, view.error),
        view.conflicts.map((conflict) =>
          h(
            'p',
            { key: conflict.component, style: { ...MUTED_TEXT, margin: '5px 0 0' } },
            `Conflict: ${conflict.component} duplicates ${conflict.primitive}. ${conflict.detail}`,
          ),
        ),
        view.missing.length > 0 &&
          h('p', { style: MUTED_TEXT }, `Unregistered alternatives: ${view.missing.join(', ')}`),
        view.owed.length > 0 &&
          h('p', { style: MUTED_TEXT }, `Owed Lean obligations: ${view.owed.join(', ')}`),
        view.checks.slice(0, 12).map((check) =>
          h(
            'p',
            { key: `${check.id}-${check.status}`, style: { ...MUTED_TEXT, margin: '4px 0 0' } },
            `${check.status}: ${check.id} — ${check.detail}`,
          ),
        ),
      ),
    checking && h('p', { role: 'status', style: MUTED_TEXT }, 'Checking design…'),
    validateError &&
      h(
        'p',
        { role: 'alert', style: { color: ERROR, marginTop: 8 } },
        `Design check failed: ${validateError}`,
      ),
    save.state === 'saving' && h('p', { role: 'status', style: MUTED_TEXT }, 'Saving…'),
    save.state === 'saved' &&
      h(
        'div',
        { style: { marginTop: 8 } },
        h(
          'p',
          { style: MUTED_TEXT },
          `Saved to ${save.path}. `,
          h(CopyButton, { text: save.path, label: 'Copy path' }),
        ),
        h(
          'div',
          { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
          h(
            'button',
            { type: 'button', style: BUTTON, disabled: busy, onClick: planScaffold },
            'Plan scaffold (no writes)',
          ),
          plan.state === 'loading' && h('span', { role: 'status', style: MUTED_TEXT }, 'Planning…'),
        ),
        plan.state === 'ready' &&
          h(
            'p',
            { style: MUTED_TEXT },
            `Plan: ${plan.value.count ?? 0} file(s), no writes. ${plan.value.note || ''}`,
          ),
        plan.state === 'error' &&
          h(
            'p',
            { role: 'alert', style: { color: ERROR } },
            `Scaffold plan failed: ${plan.message}`,
          ),
      ),
    save.state === 'exists' &&
      h(
        'p',
        { style: { color: WARN, marginTop: 8 } },
        `${save.path} already exists. `,
        h(
          'button',
          { type: 'button', style: BUTTON, disabled: busy, onClick: () => saveDesign(true) },
          'Overwrite design.json',
        ),
      ),
    save.state === 'error' &&
      h('p', { role: 'alert', style: { color: ERROR } }, `Save failed: ${save.message}`),
  )
}

function Readiness({ readiness, selectedMode: selectedModeProp = '' }) {
  const checks = Array.isArray(readiness.value?.checks) ? readiness.value.checks : []
  const setup = Array.isArray(readiness.value?.setupRequired) ? readiness.value.setupRequired : []
  const modes = readiness.value?.modes || {}
  const selectedMode = selectedModeProp || readiness.value?.selectedMode || ''
  const modeNotice = modeNoticeFor(readiness.value || {}, selectedMode)
  const selectedState = selectedMode ? modes[selectedMode] || {} : {}
  const modeDegraded =
    selectedState.degraded === true ||
    selectedState.ready === false ||
    (Array.isArray(selectedState.missing) && selectedState.missing.length > 0)
  const asideTone = modeDegraded ? 'warn' : readiness.value?.ok ? 'ok' : 'warn'
  const asideLabel = modeDegraded
    ? 'Ready with warnings'
    : readiness.value?.ok
      ? 'Ready'
      : 'Setup required'
  const needsProvider = checks.some(
    (check) =>
      (check.name === 'api-key' || check.name === 'providers') && check.status !== 'ok',
  )
  const walletCheck = checks.find((check) => check.name === 'wallet-key')
  const walletAction = !walletCheck
    ? null
    : walletCheck.status !== 'ok'
      ? { label: 'Set up wallet', focus: 'wallet' }
      : /unlock/i.test(String(walletCheck.detail || ''))
        ? { label: 'Unlock wallet', focus: 'wallet' }
        : null
  return h(
    Card,
    {
      title: 'Readiness',
      subtitle:
        'Local readiness report. Each item names a check; use Show fix for the remedy. Missing setup is never hidden as a pass.',
      aside: h(Badge, { tone: asideTone }, asideLabel),
    },
    h(
      'div',
      { style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 } },
      h(
        'button',
        {
          type: 'button',
          style: BUTTON,
          disabled: readiness.loading === true,
          onClick: () => {
            readiness.refresh?.()
            try {
              sidebarRefresh()
            } catch {
              // The sidebar store may be unavailable in a partial build.
            }
          },
        },
        readiness.loading ? 'Checking…' : 'Re-check',
      ),
      needsProvider &&
        h(
          'button',
          {
            type: 'button',
            style: { ...BUTTON, background: BRAND, color: '#ffffff', borderColor: BRAND },
            onClick: () => openProviderSetup(),
          },
          'Set up provider',
        ),
      walletAction &&
        h(
          'button',
          {
            type: 'button',
            style: BUTTON,
            onClick: () => openProviderSetup({ focus: walletAction.focus }),
          },
          walletAction.label,
        ),
    ),
    readiness.error && h('p', { style: { color: ERROR } }, readiness.error),
    Object.keys(modes).length > 0 &&
      h(
        'p',
        { style: { ...MUTED_TEXT, marginTop: 10 } },
        'Modes: ',
        Object.entries(modes)
          .map(
            ([slug, state]) =>
              `${state.label || slug} ${
                state.degraded === true || state.ready === false || (state.missing || []).length > 0
                  ? `selectable; warnings: ${(state.missing || []).join(', ') || 'runtime'}`
                  : 'ready'
              }`,
          )
          .join(' · '),
      ),
    modeNotice &&
      h(
        'p',
        { role: 'alert', style: { color: WARN, marginTop: 8, fontSize: 13 } },
        modeNotice,
      ),
    setup.length > 0 &&
      h(
        'p',
        { style: { ...MUTED_TEXT, marginTop: 10 } },
        `Blocking setup: ${setup.join(', ')}. Use the row actions or Show fix below.`,
      ),
    checks.length === 0
      ? h('p', { style: MUTED_TEXT }, readiness.value?.note || 'Readiness has not been checked yet.')
      : h(
          'details',
          { style: { marginTop: 10 } },
          h(
            'summary',
            { style: { cursor: 'pointer', ...MUTED_TEXT } },
            `Show checks (${checks.length})`,
          ),
          h(
            'div',
            {
              style: {
                display: 'grid',
                gap: 9,
                marginTop: 8,
                maxHeight: 320,
                overflowY: 'auto',
                paddingRight: 6,
              },
            },
            checks.map((check) => {
              const optional =
                Boolean(selectedMode) &&
                Array.isArray(check.requiredFor) &&
                !check.requiredFor.includes(selectedMode)
              return h(
                'div',
                { key: check.name },
                h(
                  'div',
                  {
                    style: {
                      display: 'grid',
                      gridTemplateColumns: '110px 90px 1fr',
                      gap: 8,
                      alignItems: 'baseline',
                    },
                  },
                  h('strong', { style: { fontSize: 13 } }, check.name),
                  h(
                    Badge,
                    { tone: optional ? 'neutral' : statusTone(check.status) },
                    optional ? 'not used' : check.status,
                  ),
                  h(
                    'span',
                    { style: MUTED_TEXT },
                    `${check.detail}${optional ? ' · not used in this mode' : ''}`,
                  ),
                ),
                check.hint &&
                  h(
                    'details',
                    { style: { margin: '4px 0 0 118px' } },
                    h('summary', { style: { cursor: 'pointer', ...MUTED_TEXT } }, 'Show fix'),
                    h('p', { style: { ...MUTED_TEXT, margin: '4px 0' } }, check.hint),
                    h(CopyButton, { text: check.hint }),
                  ),
              )
            }),
          ),
        ),
  )
}

function NetworkCard({ name, profile }) {
  const status = profile?.status ?? 'unknown'
  const deploy = profile?.deploy ?? 'unknown'
  const tone = name === 'mainnet' ? 'fail' : deploy === 'gated' ? 'warn' : 'ok'
  return h(
    Card,
    {
      title: name === 'devnet' ? 'Devnet' : name === 'testnet' ? 'Public testnet' : 'Mainnet',
      aside: h(Badge, { tone }, name === 'devnet' && status === 'local' ? 'local' : deploy),
    },
    h('p', { style: { margin: 0 } }, status === 'local' ? 'Local, disposable' : status),
    name !== 'devnet' &&
      profile?.networkId &&
      h('p', { style: { ...MUTED_TEXT, ...WRAP_TEXT } }, `networkId: ${profile.networkId}`),
    profile?.shardId && h('p', { style: MUTED_TEXT }, `shard: ${profile.shardId}`),
    profile?.observed?.height && h('p', { style: MUTED_TEXT }, `observed height: ${profile.observed.height}`),
    Object.keys(profile?.roots ?? {}).length > 0 &&
      h(
        'p',
        { style: { ...MUTED_TEXT, marginTop: 6 } },
        `${Object.keys(profile.roots).length} recorded app root(s)`,
      ),
  )
}

function Domains({ primitives }) {
  const owners = new Map()
  for (const primitive of primitives) {
    const key = primitive.owner || 'app'
    owners.set(key, (owners.get(key) ?? 0) + 1)
  }
  return h(
    'div',
    { style: { display: 'grid', gap: 6, marginTop: 8 } },
    [...owners.entries()].sort().map(([owner, count]) =>
      h(
        'div',
        { key: owner, style: { display: 'flex', gap: 10, justifyContent: 'space-between' } },
        h('strong', { style: { fontSize: 13 } }, owner),
        h('span', { style: MUTED_TEXT }, `${count} primitive(s)`),
      ),
    ),
  )
}

function fallbackCopy(text) {
  if (typeof document === 'undefined' || !document.body) return false
  let area
  try {
    area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    return typeof document.execCommand === 'function' && document.execCommand('copy')
  } catch {
    return false
  } finally {
    if (area && area.parentNode) area.parentNode.removeChild(area)
  }
}

async function copyText(text) {
  try {
    if (typeof navigator !== 'undefined' && navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to the selection fallback.
  }
  return fallbackCopy(text)
}

function CopyButton({ text, label = 'Copy', style = BUTTON }) {
  const [status, setStatus] = React.useState('idle')
  const copy = async () => {
    const ok = await copyText(text)
    setStatus(ok ? 'copied' : 'failed')
  }
  const title =
    status === 'failed'
      ? 'The clipboard is unavailable; select the text and copy it manually.'
      : undefined
  return h(
    'button',
    { type: 'button', style, onClick: copy, ...(title ? { title } : {}) },
    status === 'copied' ? 'Copied' : status === 'failed' ? 'Copy failed' : label,
  )
}

const BUTTON = {
  marginTop: 8,
  padding: '5px 10px',
  borderRadius: 7,
  border: `1px solid ${BORDER}`,
  background: SOFT,
  color: INK,
  cursor: 'pointer',
  font: '12px/1.3 system-ui, sans-serif',
}

// ---------------------------------------------------------------------------------------
// model providers and the composer gate

const LEGAL_API_KEY = /^[\x21-\x7E]+$/
const KEY_REQUIRED_ERROR = 'Enter the provider API key:'
const EMPTY_MODEL_STATE = { status: 'idle', routable: null, groups: [] }
const CHECKING_REASON = 'Checking model providers…'
const NO_KEY_REASON =
  'No model provider is configured. Use Studio → Providers → Connect or replace key.'
const PICK_MODEL_REASON = 'Choose a model to start.'
const CATALOG_ERROR_REASON = 'The model catalog could not load. Open Studio → Providers and connect or replace the key.'

// ---------------------------------------------------------------------------------------
// studio connection, signed-out and sign-out state

const HEALTH_PATH = '/rhobuilder/api/health'
const HEALTH_TIMEOUT_MS = 5000
const WAKE_AFTER_MS = 60_000
const DISCONNECT_GRACE_MS = 3000
const SIGNED_OUT_ERROR = 'Signed out — use Sign in again.'

let studioNoticeState = Object.freeze({
  phase: 'idle',
  config: null,
  detail: null,
  dismissedPhase: null,
})
const studioNoticeListeners = new Set()
let studioProbe = null
let studioPrimed = false
let studioPriming = null
let studioEpoch = 0

function studioNoticeSnapshot() {
  return studioNoticeState
}

function subscribeStudioNotice(listener) {
  studioNoticeListeners.add(listener)
  return () => {
    studioNoticeListeners.delete(listener)
  }
}

function mergeStudioNotice(patch) {
  const next = { ...studioNoticeState, ...patch }
  if (next.phase === 'idle') next.dismissedPhase = null
  if (
    next.phase === studioNoticeState.phase &&
    next.config === studioNoticeState.config &&
    next.detail === studioNoticeState.detail &&
    next.dismissedPhase === studioNoticeState.dismissedPhase
  ) {
    return studioNoticeState
  }
  studioNoticeState = Object.freeze(next)
  for (const listener of [...studioNoticeListeners]) {
    try {
      listener()
    } catch {
      // One listener failing must not hide the state from the others.
    }
  }
  return studioNoticeState
}

let authChannel = null
function broadcastAuthPhase(phase) {
  try {
    if (!authChannel && typeof globalThis.BroadcastChannel === 'function') {
      authChannel = new globalThis.BroadcastChannel('rhobuilder.auth')
    }
    authChannel?.postMessage?.({ phase })
  } catch {
    // Cross-tab sync is best effort.
  }
}

function subscribeAuthPhase(listener) {
  try {
    if (typeof globalThis.BroadcastChannel !== 'function') return () => {}
    const channel = new globalThis.BroadcastChannel('rhobuilder.auth')
    channel.onmessage = (event) => listener(event?.data?.phase)
    return () => channel.close()
  } catch {
    return () => {}
  }
}

function setStudioNoticePhase(phase) {
  const next = mergeStudioNotice({ phase })
  if (phase === 'signed-out' || phase === 'refused' || phase === 'idle') {
    broadcastAuthPhase(phase)
  }
  return next
}

function noteUserSignOut(config) {
  studioEpoch += 1
  broadcastAuthPhase('signed-out')
  return mergeStudioNotice({
    phase: 'signed-out',
    detail: 'user',
    dismissedPhase: null,
    config: config || studioNoticeState.config,
  })
}

function noticeSurface(phase, dismissedPhase) {
  if (!phase || phase === 'idle') return 'hidden'
  if (phase === 'signed-out' || phase === 'asleep') {
    return dismissedPhase === phase ? 'banner' : 'modal'
  }
  return 'banner'
}

function clientHttpUrl(value) {
  if (!value) return undefined
  try {
    const url = new URL(String(value))
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    if (url.username || url.password) return undefined
    return url.href
  } catch {
    return undefined
  }
}

// @state:SM-UI-001
function classifyHealth(status, online = true, code = undefined) {
  if (online === false) return { phase: 'offline' }
  if (status === 200) return { phase: 'connected' }
  if (status === 401) return { phase: 'signed-out' }
  if (status === 403) {
    return { phase: code === 'untrusted-origin' ? 'refused' : 'signed-out' }
  }
  if (status === 503) return { phase: code === 'busy' ? 'busy' : 'asleep' }
  if (status === 404 || status === 405) return { phase: 'legacy' }
  return { phase: 'unreachable', status }
}

function connectionBlockReason(phase) {
  switch (phase) {
    case 'checking':
      return 'Reconnecting to the studio… Reload if this takes more than a few seconds.'
    case 'signed-out':
      return 'You are signed out of this studio. Use Sign in again.'
    case 'asleep':
      return 'This hosted studio went to sleep. Sign in again to wake it.'
    case 'busy':
      return 'All studio slots are busy right now. Retry in a moment.'
    case 'offline':
      return 'You are offline. Your work is saved; reconnect to continue.'
    case 'unreachable':
      return 'The studio is unreachable. Retry or reload; your work is saved.'
    case 'refused':
      return 'This browser was refused by the studio. Check the proxy Host/Origin settings.'
    default:
      return undefined
  }
}

function sessionCardCopy(info = {}) {
  const hosted = info?.hosted === true
  const accountUrl = clientHttpUrl(info?.accountUrl)
  if (!hosted) {
    return {
      title: 'This studio runs on this machine.',
      body: 'The browser session lasts until you sign out or its cookie expires.',
      accountUrl: undefined,
    }
  }
  const body = 'Chats and designs are saved; you will sign in again to restart it.'
  const idle = Number(info?.idleMinutes)
  if (Number.isInteger(idle) && idle > 0) {
    return {
      title: `This hosted studio is stopped after about ${idle} minutes without a live studio connection.`,
      body,
      accountUrl,
    }
  }
  return {
    title: 'This is a hosted studio. It may stop after a period without a live connection.',
    body,
    accountUrl,
  }
}

function noticeCopy(phase, info = {}, detail = null) {
  const accountUrl = clientHttpUrl(info?.accountUrl)
  const idle = Number(info?.idleMinutes)
  const signInMode = accountUrl ? 'account' : 'paste'
  switch (phase) {
    case 'checking':
      return {
        title: 'Reconnecting to your studio…',
        body: 'This usually takes a moment. Reload if it does not finish.',
        actions: ['reload'],
        accountUrl,
      }
    case 'signed-out':
      return {
        title: 'Signed out',
        body:
          detail === 'user'
            ? 'You signed out of this browser. Your chats and designs are saved.'
            : 'Your studio session ended. Your chats and designs are saved.',
        actions: [],
        signInMode,
        accountUrl,
      }
    case 'asleep':
      return {
        title: 'Studio asleep',
        body:
          (Number.isInteger(idle) && idle > 0
            ? `This hosted studio stopped after about ${idle} minutes without a live connection. `
            : 'This hosted studio stopped after a period without a live connection. ') +
          'Nothing is lost; sign in again to wake it.',
        actions: [],
        signInMode,
        accountUrl,
      }
    case 'busy':
      return {
        title: 'Studio is busy',
        body: 'All studio slots are busy right now. Nothing was lost; retry in a moment.',
        actions: ['retry'],
        accountUrl,
      }
    case 'offline':
      return {
        title: "You're offline",
        body: 'Your work is saved. Reconnect to continue.',
        actions: ['retry'],
        accountUrl,
      }
    case 'unreachable':
      return {
        title: "Can't reach the studio",
        body: 'Your work is saved. Check that the studio is running, then retry or reload.',
        actions: ['retry', 'reload'],
        accountUrl,
      }
    case 'refused':
      return {
        title: 'This browser was refused',
        body:
          'The studio Host/Origin fence rejected this tab. Check the proxy configuration or open the studio at its configured address.',
        actions: ['reload'],
        accountUrl,
      }
    default:
      return undefined
  }
}

function currentOrigin() {
  try {
    return globalThis.location?.origin
  } catch {
    return undefined
  }
}

function validateLaunchLink(raw, origin = currentOrigin()) {
  const value = String(raw ?? '').trim()
  if (!value) return { ok: false, error: 'Paste the link the launcher printed.' }
  let url
  try {
    url = new URL(value)
  } catch {
    return { ok: false, error: 'Paste the full studio link, including ?token=…' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: 'That is not an http studio link.' }
  }
  if (url.username || url.password) {
    return { ok: false, error: 'That link contains credentials; use the plain studio link.' }
  }
  const tokens = url.searchParams.getAll('token')
  if (tokens.length !== 1 || !tokens[0].trim()) {
    return { ok: false, error: 'That link has no sign-in token.' }
  }
  let current
  try {
    current = origin ? new URL(origin) : undefined
  } catch {
    current = undefined
  }
  if (current && url.origin !== current.origin) {
    return {
      ok: false,
      error: `That link is for ${url.origin}; this studio is ${current.origin}. Open that link in its own tab, or use this studio's link.`,
    }
  }
  return { ok: true, href: url.href }
}

async function openSignInLink(href) {
  let response
  try {
    response = await fetch(href, {
      credentials: 'same-origin',
      redirect: 'follow',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    })
  } catch {
    return {
      ok: false,
      error: "Couldn't reach the studio. Check that it is running and try again.",
    }
  }
  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      error: 'That sign-in link is no longer valid. Copy the current link from the launcher.',
    }
  }
  if (!response.ok && !response.redirected) {
    return {
      ok: false,
      error: `Sign-in failed (HTTP ${response.status}). Copy the current link from the launcher.`,
    }
  }
  try {
    const target = new URL(href)
    globalThis.location?.assign?.(`${target.origin}/`)
  } catch {
    // A shell without location cannot reload itself.
  }
  return { ok: true }
}

async function requestSignOut(fetchImpl = fetch) {
  let response
  try {
    response = await fetchImpl('/rhobuilder/api/session/sign-out', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    })
  } catch {
    return { ok: false, error: 'Sign out failed. Check the connection and try again.' }
  }
  if (response.status === 403) {
    return {
      ok: false,
      error: 'This browser was refused by the studio; nothing was signed out.',
    }
  }
  if (!response.ok) {
    return { ok: false, error: `Sign out failed (HTTP ${response.status}). Try again.` }
  }
  let config = null
  try {
    config = await response.json()
  } catch {
    config = null
  }
  if (config?.ok === false) {
    return { ok: false, error: config.error || 'Sign out failed. Try again.' }
  }
  return { ok: true, config }
}

function studioOnline() {
  try {
    return globalThis.navigator?.onLine !== false
  } catch {
    return true
  }
}

async function fetchHealthOnce(timeoutMs = HEALTH_TIMEOUT_MS) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(HEALTH_PATH, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    })
    let config = null
    try {
      config = await response.json()
    } catch {
      config = null
    }
    return { status: response.status, config }
  } finally {
    clearTimeout(timer)
  }
}

async function probeStudio(timeoutMs = HEALTH_TIMEOUT_MS) {
  if (studioProbe) return studioProbe
  const epoch = studioEpoch
  const apply = (patch) =>
    epoch === studioEpoch ? mergeStudioNotice(patch) : studioNoticeState
  studioProbe = (async () => {
    if (!studioOnline()) return apply({ phase: 'offline' })
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const result = await fetchHealthOnce(timeoutMs)
        const verdict = classifyHealth(
          result.status,
          studioOnline(),
          result.config?.code,
        )
        if (verdict.phase === 'connected') {
          return apply({
            phase: 'idle',
            config: result.config || studioNoticeState.config,
          })
        }
        if (verdict.phase === 'legacy') {
          return apply({ phase: 'idle' })
        }
        return apply({
          phase: verdict.phase,
          config: result.config || studioNoticeState.config,
        })
      } catch {
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 750))
          continue
        }
      }
    }
    return apply({ phase: 'unreachable' })
  })().finally(() => {
    studioProbe = null
  })
  return studioProbe
}

function connectionOf(ctx) {
  try {
    if (ctx && typeof ctx.get === 'function') {
      const found = ctx.get('connection')
      if (found) return found
    }
    return ctx?.connection
  } catch {
    return undefined
  }
}

function beginStudioProbe(ctx) {
  if (['signed-out', 'asleep', 'refused'].includes(studioNoticeState.phase)) {
    return Promise.resolve(studioNoticeState)
  }
  if (!studioOnline()) {
    setStudioNoticePhase('offline')
    return Promise.resolve(studioNoticeState)
  }
  setStudioNoticePhase('checking')
  const connection = connectionOf(ctx)
  try {
    const state = connection?.state?.getSnapshot?.()
    if (state !== undefined && state !== 'connected') connection?.reconnect?.()
  } catch {
    // A shell without a usable connection keeps the HTTP probe.
  }
  return probeStudio()
}

async function primeStudioConfig() {
  if (studioPrimed) return
  if (studioPriming) return studioPriming
  studioPriming = (async () => {
    try {
      const result = await fetchHealthOnce()
      if (result.status === 200 && result.config) {
        mergeStudioNotice({ config: result.config })
        studioPrimed = true
      }
    } catch {
      // Priming is best-effort; the next probe retries instead of disabling it forever.
    } finally {
      studioPriming = null
    }
  })()
  return studioPriming
}

async function studioFetch(path, options = {}) {
  const response = await fetch(path, { credentials: 'same-origin', ...options })
  if (response.status === 401) {
    // A wallet WrongPassword is also a 401 but carries a wallet `kind`; it is not a
    // studio session sign-out and must keep its own error copy.
    let body = {}
    try {
      body = await response.clone().json()
    } catch {
      body = {}
    }
    if (body?.code === 'signed-out' || body?.schema === 'rhobuilder.session/v1' || !body?.kind) {
      setStudioNoticePhase('signed-out')
      throw new Error(SIGNED_OUT_ERROR)
    }
    return response
  }
  if (response.status === 403) {
    let code = ''
    try {
      code = (await response.clone().json())?.code || ''
    } catch {
      code = ''
    }
    setStudioNoticePhase(code === 'untrusted-origin' ? 'refused' : 'signed-out')
    throw new Error(
      code === 'untrusted-origin'
        ? 'This browser was refused by the studio.'
        : SIGNED_OUT_ERROR,
    )
  }
  return response
}

function useStudioNotice() {
  return React.useSyncExternalStore(subscribeStudioNotice, studioNoticeSnapshot)
}

const DIALOG_FOCUSABLE =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

function nextFocusIndex(current, delta, length) {
  if (length <= 0) return -1
  return (current + delta + length) % length
}

function trapTabKey(event, items) {
  if (event.key !== 'Tab' || items.length === 0) return false
  const active = items.indexOf(
    typeof document !== 'undefined' ? document.activeElement : null,
  )
  const next = active < 0 ? 0 : nextFocusIndex(active, event.shiftKey ? -1 : 1, items.length)
  if (typeof event.preventDefault === 'function') event.preventDefault()
  items[next].focus()
  return true
}

function useDialogFocus({ enabled = true, onClose } = {}) {
  const ref = React.useRef(null)
  const closeRef = React.useRef(onClose)
  closeRef.current = onClose
  React.useEffect(() => {
    if (!enabled || typeof document === 'undefined') return undefined
    const doc = document
    const previous = doc.activeElement
    const focusables = () => {
      try {
        return ref.current ? Array.from(ref.current.querySelectorAll(DIALOG_FOCUSABLE)) : []
      } catch {
        return []
      }
    }
    const items = focusables()
    if (items.length > 0) items[0].focus()
    else if (ref.current && typeof ref.current.focus === 'function') ref.current.focus()
    const onKey = (event) => {
      if (event.key === 'Escape') {
        if (typeof event.preventDefault === 'function') event.preventDefault()
        closeRef.current?.()
        return
      }
      if (event.key === 'Tab') trapTabKey(event, focusables())
    }
    doc.addEventListener('keydown', onKey)
    return () => {
      doc.removeEventListener('keydown', onKey)
      if (previous && typeof previous.focus === 'function') previous.focus()
    }
  }, [enabled])
  return ref
}

function ConnectionNoticeView({
  phase,
  detail,
  config,
  dismissedPhase,
  paste,
  handlers,
}) {
  const surface = noticeSurface(phase, dismissedPhase)
  const focusRef = useDialogFocus({
    enabled: surface === 'modal',
    onClose: handlers?.onStay,
  })
  if (surface === 'hidden') return null
  const copy = noticeCopy(phase, config || {}, detail)
  if (!copy) return null
  const pasteOpen = Boolean(paste?.open)
  const primary =
    copy.signInMode === 'account' && copy.accountUrl
      ? h(
          'a',
          {
            key: 'signin',
            href: copy.accountUrl,
            style: {
              ...BUTTON,
              background: BRAND,
              color: '#ffffff',
              borderColor: BRAND,
              textDecoration: 'none',
            },
          },
          'Sign in again',
        )
      : h(
          'button',
          {
            key: 'signin',
            type: 'button',
            style: { ...BUTTON, background: BRAND, color: '#ffffff', borderColor: BRAND },
            onClick: handlers?.onSignIn,
          },
          'Sign in again',
        )
  const bannerActions = []
  if (copy.actions.includes('retry')) {
    bannerActions.push(
      h('button', { key: 'retry', type: 'button', style: BUTTON, onClick: handlers?.onRetry }, 'Try again'),
    )
  }
  if (copy.actions.includes('reload')) {
    bannerActions.push(
      h('button', { key: 'reload', type: 'button', style: BUTTON, onClick: handlers?.onReload }, 'Reload'),
    )
  }
  if ((phase === 'signed-out' || phase === 'asleep') && dismissedPhase === phase) {
    bannerActions.push(primary)
  }
  if (surface === 'banner') {
    return h(
      'div',
      {
        role: 'status',
        style: {
          position: 'fixed',
          top: 12,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 1100,
          display: 'flex',
          gap: 8,
          alignItems: 'center',
          flexWrap: 'wrap',
          maxWidth: 'calc(100vw - 32px)',
          padding: '8px 12px',
          border: `1px solid ${BORDER}`,
          borderRadius: 10,
          background: SOFT,
          color: INK,
          font: '13px/1.4 system-ui, sans-serif',
          boxShadow: '0 8px 24px rgba(11, 18, 32, 0.16)',
        },
      },
      h('strong', { key: 'title' }, copy.title),
      h('span', { key: 'body', style: { color: MUTED } }, copy.body),
      bannerActions,
    )
  }
  const secondary = h(
    'button',
    {
      key: 'stay',
      type: 'button',
      style: BUTTON,
      onClick: handlers?.onStay,
    },
    phase === 'asleep' ? 'Not now' : 'Stay signed out',
  )
  const pasteBody = pasteOpen
    ? h(
        'div',
        { style: { marginTop: 12 } },
        h(
          'label',
          {
            htmlFor: 'rhobuilder-signin-link',
            style: { display: 'block', fontSize: 13, fontWeight: 600 },
          },
          'Paste the sign-in link',
        ),
        h('input', {
          id: 'rhobuilder-signin-link',
          type: 'password',
          autoFocus: true,
          value: paste?.value || '',
          placeholder: 'http://127.0.0.1:3080/?token=…',
          onChange: (event) => handlers?.onPasteChange?.(event.target.value),
          style: {
            ...FIELD,
            marginTop: 6,
            font: '13px ui-monospace, SFMono-Regular, Menlo, monospace',
          },
        }),
        h(
          'p',
          { style: { ...MUTED_TEXT, margin: '6px 0 0', fontSize: 12 } },
          'Copy the studio link from your launcher or administrator. It is a sign-in credential; it is not stored.',
        ),
        paste?.error &&
          h(
            'p',
            { role: 'alert', style: { margin: '6px 0 0', fontSize: 12, color: ERROR } },
            paste.error,
          ),
        h(
          'div',
          { style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 } },
          h(
            'button',
            {
              type: 'button',
              style: { ...BUTTON, background: BRAND, color: '#ffffff', borderColor: BRAND },
              onClick: handlers?.onSubmitPaste,
            },
            'Open link',
          ),
        ),
      )
    : null
  return h(
    'div',
    {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'rhobuilder-connection-title',
      ref: focusRef,
      tabIndex: -1,
      style: {
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        background: 'rgba(11, 18, 32, 0.34)',
      },
    },
    h(
      'div',
      { style: { ...CARD, maxWidth: 540, boxShadow: '0 18px 48px rgba(11, 18, 32, 0.22)' } },
      h(
        'strong',
        { id: 'rhobuilder-connection-title', style: { display: 'block', fontSize: 18 } },
        copy.title,
      ),
      h('p', { style: { margin: '8px 0 0', fontSize: 14, ...WRAP_TEXT } }, copy.body),
      pasteBody,
      h(
        'div',
        { style: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16 } },
        [primary, secondary],
      ),
    ),
  )
}

function ConnectionNotice({ ctx }) {
  const notice = useStudioNotice()
  const [paste, setPaste] = React.useState({ open: false, value: '', error: null })
  const connection = connectionOf(ctx)
  React.useEffect(() => {
    setPaste({ open: false, value: '', error: null })
  }, [notice.phase])
  React.useEffect(() => {
    const doc = globalThis.document
    const win = globalThis.window
    let hiddenAt = 0
    let disconnectTimer
    let unsubscribe
    const start = () => {
      void beginStudioProbe(ctx)
    }
    const onVisibility = () => {
      if (!doc) return
      if (doc.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      if (hiddenAt && Date.now() - hiddenAt >= WAKE_AFTER_MS) {
        hiddenAt = 0
        start()
      }
    }
    const onPageShow = (event) => {
      if (event?.persisted) start()
    }
    const onOnline = () => start()
    const onOffline = () => setStudioNoticePhase('offline')
    const onFocus = () => {
      if (hiddenAt && Date.now() - hiddenAt >= WAKE_AFTER_MS) {
        hiddenAt = 0
        start()
      }
    }
    const stateSource = connection?.state
    if (stateSource?.subscribe) {
      const check = () => {
        const state = stateSource.getSnapshot?.()
        if (state === 'connected') {
          if (disconnectTimer !== undefined) {
            clearTimeout(disconnectTimer)
            disconnectTimer = undefined
          }
          if (['checking', 'unreachable', 'offline'].includes(studioNoticeState.phase)) {
            setStudioNoticePhase('idle')
          }
          void primeStudioConfig()
        } else if (state === 'disconnected' && disconnectTimer === undefined) {
          disconnectTimer = setTimeout(start, DISCONNECT_GRACE_MS)
        }
      }
      unsubscribe = stateSource.subscribe(check)
      check()
    }
    const unsubscribeAuth = subscribeAuthPhase((phase) => {
      if (phase === 'signed-out') {
        studioEpoch += 1
        mergeStudioNotice({ phase: 'signed-out', dismissedPhase: null })
      } else if (phase === 'idle' && studioNoticeState.phase === 'signed-out') {
        mergeStudioNotice({ phase: 'idle' })
      }
    })
    doc?.addEventListener?.('visibilitychange', onVisibility)
    win?.addEventListener?.('pageshow', onPageShow)
    win?.addEventListener?.('online', onOnline)
    win?.addEventListener?.('offline', onOffline)
    win?.addEventListener?.('focus', onFocus)
    start()
    return () => {
      unsubscribeAuth?.()
      unsubscribe?.()
      if (disconnectTimer !== undefined) clearTimeout(disconnectTimer)
      doc?.removeEventListener?.('visibilitychange', onVisibility)
      win?.removeEventListener?.('pageshow', onPageShow)
      win?.removeEventListener?.('online', onOnline)
      win?.removeEventListener?.('offline', onOffline)
      win?.removeEventListener?.('focus', onFocus)
    }
  }, [ctx])
  const handlers = {
    onRetry: () => {
      void beginStudioProbe(ctx)
    },
    onReload: () => {
      try {
        globalThis.location?.reload?.()
      } catch {
        // A shell without location cannot reload itself.
      }
    },
    onSignIn: () => {
      const copy = noticeCopy(notice.phase, notice.config || {}, notice.detail)
      if (copy?.signInMode === 'account' && copy.accountUrl) {
        try {
          globalThis.location?.assign?.(copy.accountUrl)
        } catch {
          // A shell without location cannot navigate.
        }
        return
      }
      mergeStudioNotice({ dismissedPhase: null })
      setPaste((current) => ({ ...current, open: true, error: null }))
    },
    onPasteChange: (value) => {
      setPaste((current) => ({ ...current, value, error: null }))
    },
    onSubmitPaste: async () => {
      const check = validateLaunchLink(paste.value)
      if (!check.ok) {
        setPaste((current) => ({ ...current, error: check.error }))
        return
      }
      const result = await openSignInLink(check.href)
      if (!result.ok) {
        setPaste((current) => ({ ...current, error: result.error }))
      }
    },
    onStay: () => {
      setPaste({ open: false, value: '', error: null })
      mergeStudioNotice({ dismissedPhase: notice.phase })
    },
  }
  return h(ConnectionNoticeView, { ...notice, paste, handlers })
}

let STUDIO_PROVIDERS = []
let preferredProvider
const STUDIO_SESSION_TOKENS = new Map()

let providerCatalogPromise
let providerSetupOpen = false
let providerSetupSlug = ''
let providerSetupFocus = 'provider'
let providerSetupVersion = 0
const providerSetupListeners = new Set()

function notifyProviderSetup() {
  for (const listener of providerSetupListeners) listener()
}

function subscribeProviderSetup(listener) {
  providerSetupListeners.add(listener)
  return () => providerSetupListeners.delete(listener)
}

function openProviderSetup(options = {}) {
  const next = typeof options === 'string' ? { slug: options } : options || {}
  providerSetupSlug = next.slug || ''
  providerSetupFocus = next.focus === 'wallet' ? 'wallet' : 'provider'
  providerSetupOpen = true
  notifyProviderSetup()
}

function closeProviderSetup() {
  providerSetupOpen = false
  providerSetupSlug = ''
  providerSetupFocus = 'provider'
  notifyProviderSetup()
}

function bumpProviderSetupVersion() {
  providerSetupVersion += 1
  notifyProviderSetup()
}

function useProviderSetupOpen() {
  return React.useSyncExternalStore(subscribeProviderSetup, () => providerSetupOpen)
}

function useProviderSetupFocus() {
  return React.useSyncExternalStore(subscribeProviderSetup, () => providerSetupFocus)
}

function useProviderSetupVersion() {
  return React.useSyncExternalStore(subscribeProviderSetup, () => providerSetupVersion)
}

const SETUP_PROBE_TIMEOUT_MS = 8000

function withTimeout(value, ms, label, timers) {
  // Browser timer functions are Web IDL operations: calling one with an
  // arbitrary receiver (for example `timers.setTimeout(...)`) throws
  // "Illegal invocation". Route the default path through closures over
  // `globalThis` so the receiver is always the window; injected timers stay
  // method calls so the tests can supply a fake clock.
  const setTimer =
    timers && typeof timers.setTimeout === 'function'
      ? (fn, delay) => timers.setTimeout(fn, delay)
      : (fn, delay) => globalThis.setTimeout(fn, delay)
  const clearTimer =
    timers && typeof timers.clearTimeout === 'function'
      ? (id) => timers.clearTimeout(id)
      : (id) => globalThis.clearTimeout(id)
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimer(() => {
      if (settled) return
      settled = true
      reject(new Error(`${label} did not answer within ${Math.round(ms / 1000)} seconds.`))
    }, ms)
    Promise.resolve(value).then(
      (result) => {
        if (settled) return
        settled = true
        clearTimer(timer)
        resolve(result)
      },
      (failure) => {
        if (settled) return
        settled = true
        clearTimer(timer)
        reject(failure)
      },
    )
  })
}

function callWithin(
  target,
  method,
  label,
  args = [],
  timeoutMs = SETUP_PROBE_TIMEOUT_MS,
) {
  if (!target || typeof target[method] !== 'function') {
    return Promise.resolve({
      ok: false,
      error: { message: `This DSH build does not expose ${label}.` },
    })
  }
  try {
    return withTimeout(target[method](...args), timeoutMs, label)
  } catch (failure) {
    return Promise.resolve({
      ok: false,
      error: { message: failure?.message || `${label} failed.` },
    })
  }
}

function loadProviderCatalog(force = false, timeoutMs = SETUP_PROBE_TIMEOUT_MS) {
  if (!force && STUDIO_PROVIDERS.length > 0) return Promise.resolve(STUDIO_PROVIDERS)
  if (!force && providerCatalogPromise) return providerCatalogPromise
  providerCatalogPromise = withTimeout(
    studioFetch('/rhobuilder/api/studio/providers'),
    timeoutMs,
    'Provider declarations',
  )
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.json()
    })
    .then((catalog) => {
      STUDIO_PROVIDERS = Array.isArray(catalog.providers) ? catalog.providers : []
      if (typeof catalog.browserCredentials === 'boolean') {
        rememberBrowserCredentialMode(catalog.browserCredentials)
      }
      return STUDIO_PROVIDERS
    })
    .catch((error) => {
      providerCatalogPromise = undefined
      throw error
    })
  return providerCatalogPromise
}

const BROWSER_CREDENTIALS_KEY = 'rhobuilder.credentials'
let browserCredentialsMode = null
let browserCredentialsModePromise = null
let browserCredentialsHydration = Promise.resolve(false)

function rememberBrowserCredentialMode(enabled) {
  browserCredentialsMode = enabled === true
  browserCredentialsModePromise = Promise.resolve(browserCredentialsMode)
}

function browserCredentialStorage() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function readBrowserCredentials() {
  const storage = browserCredentialStorage()
  if (!storage) return {}
  try {
    const parsed = JSON.parse(storage.getItem(BROWSER_CREDENTIALS_KEY) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function writeBrowserCredential(ref, value) {
  const storage = browserCredentialStorage()
  if (
    !storage ||
    typeof ref !== 'string' ||
    ref.length === 0 ||
    typeof value !== 'string' ||
    value.length === 0
  ) {
    return false
  }
  try {
    const all = readBrowserCredentials()
    all[ref] = value
    storage.setItem(BROWSER_CREDENTIALS_KEY, JSON.stringify(all))
    return true
  } catch {
    return false
  }
}

function removeBrowserCredential(ref) {
  const storage = browserCredentialStorage()
  if (!storage) return false
  try {
    const all = readBrowserCredentials()
    delete all[ref]
    if (Object.keys(all).length === 0) storage.removeItem(BROWSER_CREDENTIALS_KEY)
    else storage.setItem(BROWSER_CREDENTIALS_KEY, JSON.stringify(all))
    return true
  } catch {
    return false
  }
}

function browserCredentialMode() {
  if (browserCredentialsMode !== null) return Promise.resolve(browserCredentialsMode)
  if (!browserCredentialsModePromise) {
    browserCredentialsModePromise = fetch('/rhobuilder/api/studio/catalog', {
      credentials: 'same-origin',
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((catalog) => {
        if (typeof catalog?.browserCredentials === 'boolean') {
          rememberBrowserCredentialMode(catalog.browserCredentials)
          return browserCredentialsMode
        }
        browserCredentialsModePromise = null
        return false
      })
      .catch(() => {
        browserCredentialsModePromise = null
        return false
      })
  }
  return browserCredentialsModePromise
}

async function hydrateBrowserCredentials(ctx) {
  const stored = readBrowserCredentials()
  if (Object.keys(stored).length === 0) return false
  if (!(await browserCredentialMode())) return false
  const set = ctx?.remote?.credentials?.set
  if (typeof set !== 'function') return false
  for (const [ref, value] of Object.entries(stored)) {
    if (typeof value !== 'string' || value.length === 0) continue
    try {
      await set(ref, value)
    } catch {
      // A later page load retries; one failed key must not block the others.
    }
  }
  return true
}

function safeLink(value) {
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    return ''
  }
  if (
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    parsed.username === '' &&
    parsed.password === '' &&
    parsed.search === '' &&
    parsed.hash === ''
  ) {
    return parsed.href
  }
  return ''
}

function providerRefs(providers) {
  return [
    ...new Set(
      [...providers.map((provider) => provider.ref), 'RHOBUILDER_DSH_API_KEY'].filter(Boolean),
    ),
  ]
}

function billingLinks(providers) {
  return providers
    .map((provider) => ({ label: provider.label || provider.slug, href: safeLink(provider.billingURL) }))
    .filter((link) => link.href)
}

function credentialBadge(configured, error) {
  if (error) return { tone: 'warn', label: 'Key status unavailable' }
  return configured
    ? { tone: 'ok', label: 'Key stored' }
    : { tone: 'warn', label: 'No key' }
}

function emptyStateCopy({ error, count, message } = {}) {
  if (error) return undefined
  if (count > 0) return undefined
  return message
}

function hostedKeyCopy(hosted, browser = false) {
  if (browser) {
    return 'A blank key keeps the browser-stored one. The key stays in this browser and is sent to the host in memory only; the Studio API never returns it.'
  }
  return hosted
    ? "A blank key keeps the stored one. This key is stored only in this instance's DSH home (mode 0600) and is not shared with other users on this server."
    : 'A blank key keeps the stored one. The Studio API never returns the key; use Connect or replace key here.'
}

function validEndpoint(value) {
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    return false
  }
  return (
    (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
    parsed.username === '' &&
    parsed.password === '' &&
    parsed.search === '' &&
    parsed.hash === ''
  )
}

function providerModels(provider, model) {
  const declared = (Array.isArray(provider?.models) ? provider.models : [])
    .map((entry) => (typeof entry === 'string' ? entry : entry?.id))
    .filter(Boolean)
  const chosen = String(model ?? '').trim()
  if (provider?.slug === 'custom') return chosen ? [{ id: chosen }] : []
  const ids = chosen && !declared.includes(chosen) ? [chosen, ...declared] : declared
  return ids.map((id) => ({ id }))
}

function configurationOps(provider, endpoint, model) {
  const path = Array.isArray(provider.path) ? provider.path : []
  const ops = [{ op: 'set', path: [...path, 'baseURL'], value: endpoint }]
  const ref = String(provider.ref ?? '').trim()
  if (provider.ns === 'llm-deepseek') {
    // `dsh-llm-deepseek` defaults this to DEEPSEEK_API_KEY, but write it explicitly so a
    // declaration rename cannot silently point at the wrong credential.
    if (ref) ops.push({ op: 'set', path: [...path, 'apiKeyEnv'], value: ref })
    // DeepSeek resolves an id-only model list as a custom catalog and stops following
    // the official /models listing. Only pass through full model entries.
    const detailed = (Array.isArray(provider.models) ? provider.models : []).filter(
      (entry) => entry && typeof entry === 'object',
    )
    if (detailed.length) ops.push({ op: 'set', path: [...path, 'models'], value: detailed })
    return ops
  }
  if (provider.ns === 'llm-pi-ai') {
    if (provider.label) {
      ops.push({ op: 'set', path: [...path, 'displayName'], value: provider.label })
    }
    if (ref) ops.push({ op: 'set', path: [...path, 'apiKeyEnv'], value: ref })
    ops.push({ op: 'set', path: [...path, 'api'], value: provider.api || 'openai-completions' })
    const models = providerModels(provider, model)
    if (models.length) ops.push({ op: 'set', path: [...path, 'models'], value: models })
  }
  return ops
}

function walletMissing(wallet) {
  return !wallet || wallet.incoming === true || wallet.configured !== true
}

function walletLocked(wallet) {
  return (
    Boolean(wallet) &&
    wallet.configured === true &&
    wallet.incoming !== true &&
    wallet.locked !== false
  )
}

function providerChoice(list, requestedSlug = '', currentId = '') {
  const rows = Array.isArray(list) ? list : []
  return (
    (requestedSlug && rows.find((item) => item.slug === requestedSlug)) ||
    (currentId && rows.find((item) => item.slug === currentId)) ||
    rows[0] ||
    null
  )
}

function setupNeeds(input = {}) {
  const {
    manualOpen = false,
    dismissed = false,
    walletDismissed = false,
    focus = 'provider',
    probeReady = false,
    providersCount = 0,
    gatewayConfigured = false,
    modelsOk = false,
    modelGroups = 0,
    catalogError = false,
    wallet,
  } = input
  const missingWallet = walletMissing(wallet)
  const providerNeeded =
    probeReady === true &&
    (providersCount === 0 ||
      (!gatewayConfigured && (catalogError === true || modelsOk !== true || modelGroups === 0)))
  // The two paths are independent: skipping one must leave the other visible. The
  // `dismissed` flag means "provider skipped"; `walletDismissed` means "wallet skipped".
  const providerSection = (manualOpen === true || providerNeeded) && dismissed !== true
  const walletSection = (manualOpen === true || missingWallet) && walletDismissed !== true
  const open = manualOpen === true || (probeReady === true && (providerSection || walletSection))
  const providerVisible = open && providerSection
  const walletVisible = open && walletSection
  const order = focus === 'wallet' ? ['wallet', 'provider'] : ['provider', 'wallet']
  const sections = order.filter((section) =>
    section === 'provider' ? providerVisible : walletVisible,
  )
  const complete = probeReady === true && providerNeeded === false && missingWallet === false
  let title = 'Provider and deploy wallet'
  if (providerNeeded && missingWallet) title = 'Finish studio setup'
  else if (providerNeeded) title = 'Connect a model provider'
  else if (missingWallet) title = 'Set up deploy wallet'
  let subtitle =
    'Two independent paths: an AI model provider (API key) and a crypto wallet (rholo REV). A configured but locked wallet never blocks chat.'
  if (providerNeeded && missingWallet) {
    subtitle =
      'Two independent paths: connect an AI model provider with an API key, and set up a crypto wallet. Either can be skipped; readiness stays honest.'
  } else if (providerNeeded && dismissed === true) {
    subtitle =
      'The provider path was skipped; readiness keeps a warning until a model is configured. The crypto wallet path below is independent.'
  } else if (providerNeeded) {
    subtitle =
      'The composer stays blocked until a model is available. The crypto wallet path is independent and still works.'
  } else if (missingWallet && walletDismissed === true) {
    subtitle =
      'The wallet path was skipped; readiness keeps a warning until one exists. The provider path is independent.'
  } else if (missingWallet) {
    subtitle =
      'Chat works without a wallet. Set one up to see balances and sign testnet deploys.'
  }
  return {
    open,
    providerNeeded,
    walletMissing: missingWallet,
    walletLocked: walletLocked(wallet),
    complete,
    sections,
    title,
    subtitle,
  }
}

function providerActionLabel(provider, keyConfigured, busy = false) {
  if (busy) return 'Saving…'
  const label = provider?.label ?? 'provider'
  return keyConfigured ? `Save ${label} settings` : `Connect ${label}`
}

function providerSaveNotice(provider, options = {}) {
  const {
    storedKey = false,
    keptKey = false,
    modelsOk = true,
    walletMissing: pendingWallet = false,
  } = options
  const label = provider?.label ?? 'The provider'
  if (modelsOk !== true) {
    return `${label} settings were saved, but no model catalog appeared yet. Retry in a moment, or check the endpoint and key.`
  }
  const key = storedKey
    ? ' The key was stored.'
    : keptKey
      ? ' The stored key was kept.'
      : ''
  const wallet = pendingWallet
    ? ' Next: create the local deploy wallet below, or skip it for now.'
    : ''
  return `${label} is connected.${key}${wallet}`
}

function modelApplyBlocker({ active, provider, model } = {}) {
  if (!active) return 'Start or select a session first.'
  if (!provider || !model) return 'Choose a model to start.'
  return undefined
}

function sessionCreateBlocker(ctx) {
  if (!ctx?.remote?.session || typeof ctx.remote.session.create !== 'function') {
    return 'This DSH build does not expose session creation. Open a new session from the DSH sidebar, then return to Studio.'
  }
  return undefined
}

function gateReason(state, options = {}) {
  const { stalled = false, loadError = '' } = options
  if (loadError) return `The model catalog could not load: ${loadError}`
  if (!state || state.status === 'idle' || state.status === 'loading') {
    return stalled ? CATALOG_ERROR_REASON : CHECKING_REASON
  }
  if (state.status === 'error') return CATALOG_ERROR_REASON
  if (state.routable === true) return undefined
  if (!state.groups || state.groups.length === 0) return NO_KEY_REASON
  return PICK_MODEL_REASON
}

function defaultSelection(state) {
  if (!state || state.status !== 'ready' || state.routable !== false) return undefined
  if (state.pending) return undefined
  const groups = (state.groups || []).filter((group) => group.models && group.models.length > 0)
  if (groups.length === 0) return undefined
  const preferred = [preferredProvider, state.current && state.current.provider]
  let group
  for (const id of preferred) {
    if (!id) continue
    group = groups.find((item) => item.id === id || item.provider === id)
    if (group) break
  }
  if (!group) group = groups[0]
  const meta = STUDIO_PROVIDERS.find(
    (provider) => provider.provider === group.id || provider.slug === group.id,
  )
  const wanted = meta && meta.defaultModel
  const model = (wanted && group.models.find((item) => item.id === wanted)) || group.models[0]
  if (!model) return undefined
  return { provider: group.id, model: model.id }
}

function walletError(value, fallback) {
  const error = new Error(value?.error || fallback)
  if (typeof value?.hint === 'string' && value.hint) error.hint = value.hint
  if (typeof value?.kind === 'string' && value.kind) error.kind = value.kind
  if (Number.isFinite(value?.retryAfter)) error.retryAfter = value.retryAfter
  return error
}

function failureText(failure, fallback) {
  const message = failure?.message || fallback
  const hint = typeof failure?.hint === 'string' && failure.hint ? ` ${failure.hint}` : ''
  return `${message}${hint}`
}

function walletPost(path, body, options = {}) {
  return studioFetch(`/rhobuilder/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    ...options,
  }).then(async (response) => {
    const value = await response.json().catch(() => ({}))
    if (!response.ok || value?.ok === false) {
      throw walletError(value, `wallet request failed (${response.status})`)
    }
    return value
  })
}

function loadWallet(network, balance = true) {
  const query = `network=${encodeURIComponent(network)}${balance ? '&balance=1' : ''}`
  return studioFetch(`/rhobuilder/api/wallet?${query}`).then(
    async (response) => {
      const value = await response.json().catch(() => ({}))
      if (!response.ok || value?.ok === false) {
        throw walletError(value, `wallet is unavailable (${response.status})`)
      }
      return value
    },
  )
}

function loadAddressBalance(network, address, signal) {
  const query = `network=${encodeURIComponent(network)}&address=${encodeURIComponent(address)}`
  return studioFetch(`/rhobuilder/api/wallet/balance?${query}`, { signal }).then(
    async (response) => {
      const value = await response.json().catch(() => ({}))
      if (!response.ok || value?.ok === false) {
        throw walletError(value, `balance is unavailable (${response.status})`)
      }
      return value
    },
  )
}

function connectWalletAddress(ethAddress) {
  return walletPost('/wallet/connect', { ethAddress })
}

function fundAddress(network, address, signal) {
  return walletPost('/wallet/fund-address', { network, address, confirm: true }, { signal })
}

function exportKeystore() {
  return walletPost('/wallet/export-keystore', {})
}

// EIP-1193 discovery. The extension supplies only an account; rhobuilder derives
// the REV address and never asks it to sign. EIP-6963 lets two installed wallets
// announce themselves; `window.ethereum` is the fallback.
function injectedProviderCandidates(root = globalThis) {
  const injected = root?.ethereum
  if (!injected) return []
  return Array.isArray(injected.providers) && injected.providers.length > 0
    ? injected.providers.slice()
    : [injected]
}

function injectedProviderKind(provider) {
  if (!provider) return 'injected'
  // Brave also sets isMetaMask, so check isBraveWallet first.
  if (provider.isBraveWallet === true) return 'brave'
  if (provider.isMetaMask === true) return 'metamask'
  return 'injected'
}

function injectedProviderLabel(kind) {
  return kind === 'brave' ? 'Brave Wallet' : kind === 'metamask' ? 'MetaMask' : 'Browser wallet'
}

function pickInjectedProvider(root = globalThis) {
  const candidates = injectedProviderCandidates(root)
  const brave = candidates.find((provider) => provider?.isBraveWallet === true)
  const metamask = candidates.find(
    (provider) => provider?.isMetaMask === true && provider?.isBraveWallet !== true,
  )
  const provider = brave || metamask || candidates[0] || null
  return provider ? { provider, kind: injectedProviderKind(provider) } : null
}

async function requestInjectedAccounts(provider) {
  if (!provider || typeof provider.request !== 'function') {
    throw new Error('No browser wallet was detected.')
  }
  let accounts
  try {
    accounts = await provider.request({ method: 'eth_requestAccounts' })
  } catch (failure) {
    if (failure?.code === 4001) throw new Error('The wallet request was rejected.')
    throw new Error(failure?.message || 'The wallet could not provide an account.')
  }
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw new Error('The wallet returned no account.')
  }
  return String(accounts[0]).toLowerCase()
}

function watchInjectedProvider(provider, handlers = {}) {
  if (!provider || typeof provider.on !== 'function') return () => {}
  const onAccounts = (accounts) => {
    if (typeof handlers.onAccountsChanged === 'function') {
      handlers.onAccountsChanged(Array.isArray(accounts) ? accounts : [])
    }
  }
  const onChain = (chainId) => {
    if (typeof handlers.onChainChanged === 'function') handlers.onChainChanged(chainId)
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

function downloadKeystoreDocument(document, filename) {
  if (
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function' ||
    !globalThis.document?.createElement
  ) {
    return false
  }
  const blob = new Blob([document], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = globalThis.document.createElement('a')
  anchor.href = url
  anchor.download = filename || 'keystore.json'
  anchor.rel = 'noopener'
  anchor.click()
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 0)
  return true
}

// Save the V3 document where the browser can prove the outcome. The File System
// Access API reports cancellation/write failure; the anchor fallback cannot, so it
// is reported as "download requested", never as "saved".
async function saveKeystoreDocument(document, filename) {
  const text = typeof document === 'string' ? document : JSON.stringify(document)
  if (typeof globalThis.showSaveFilePicker === 'function') {
    try {
      const handle = await globalThis.showSaveFilePicker({
        suggestedName: filename || 'keystore.json',
        types: [
          {
            description: 'Web3 v3 keystore',
            accept: { 'application/json': ['.json'] },
          },
        ],
      })
      const writable = await handle.createWritable()
      await writable.write(text)
      await writable.close()
      return { ok: true, saved: true }
    } catch (failure) {
      if (failure?.name === 'AbortError') return { ok: false, cancelled: true }
      return { ok: false, error: failure?.message || 'the save dialog failed' }
    }
  }
  if (downloadKeystoreDocument(document, filename)) {
    return { ok: true, unverified: true }
  }
  return { ok: false, error: 'downloads are unavailable in this browser' }
}

function defaultFaucetSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve()
      return
    }
    const finish = () => {
      if (typeof signal?.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort)
      }
      resolve()
    }
    const onAbort = () => {
      globalThis.clearTimeout(timer)
      resolve()
    }
    const timer = globalThis.setTimeout(finish, ms)
    if (typeof signal?.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort, { once: true })
    }
  })
}

// One faucet click -> accepted -> wait for the balance. A deploy id is not
// proof of funding; only an observed balance above the starting balance is.
async function runFaucetFlow({
  request,
  readBalance,
  baselineDrops = 0,
  pollMs = 3000,
  timeoutMs = 90000,
  signal,
  onState,
  now = () => Date.now(),
  sleep = defaultFaucetSleep,
}) {
  const emit = (state, detail = {}) => {
    if (typeof onState === 'function') onState({ state, ...detail })
  }
  const started = now()
  emit('requesting')
  let accepted
  try {
    accepted = await request(signal)
  } catch (failure) {
    if (signal?.aborted) {
      emit('cancelled')
      return { state: 'cancelled' }
    }
    if (Number.isFinite(failure?.retryAfter)) {
      emit('rate_limited', { retryAfter: failure.retryAfter })
      return { state: 'rate_limited', retryAfter: failure.retryAfter }
    }
    emit('refused', { error: failure?.message || 'The faucet refused the request.' })
    return { state: 'refused', error: failure?.message || '' }
  }
  emit('accepted', { deployId: accepted?.deployId, amount: accepted?.amount })
  emit('waiting')
  for (;;) {
    if (signal?.aborted) {
      emit('cancelled')
      return { state: 'cancelled' }
    }
    if (now() - started >= timeoutMs) {
      emit('timeout')
      return { state: 'timeout' }
    }
    await sleep(pollMs, signal)
    if (signal?.aborted) {
      emit('cancelled')
      return { state: 'cancelled' }
    }
    let value
    try {
      value = await readBalance()
    } catch {
      value = undefined
    }
    const drops = Number(value?.balanceDrops ?? value)
    if (Number.isFinite(drops) && drops > Number(baselineDrops)) {
      emit('funded', { drops })
      return { state: 'funded', drops }
    }
  }
}

function faucetCopy(state, detail = {}) {
  switch (state) {
    case 'requesting':
      return 'Requesting test REV…'
    case 'accepted':
      return detail.deployId
        ? `Faucet accepted (deploy ${String(detail.deployId).slice(0, 12)}…). Waiting for the balance…`
        : 'Faucet accepted. Waiting for the balance…'
    case 'waiting':
      return 'Waiting for the balance…'
    case 'funded':
      return `Funded: ${(Number(detail.drops) / 100000000).toFixed(2)} REV.`
    case 'timeout':
      return 'The faucet accepted the request, but the balance has not appeared yet. Retry, or check the address later.'
    case 'rate_limited':
      return `Faucet rate-limited. Retry in ${detail.retryAfter || 60}s.`
    case 'refused':
      return `Faucet refused: ${detail.error || 'try again later'}`
    case 'cancelled':
      return 'Faucet request cancelled.'
    default:
      return ''
  }
}

const WALLET_EMPTY = {
  configured: false,
  locked: true,
  address: '',
  networks: [],
  balance: null,
  incoming: false,
  tenant: {},
}

function WalletCard({ ctx, compact = false, onChanged, initial, focus = 'provider' }) {
  const [wallet, setWallet] = React.useState({ ...WALLET_EMPTY, ...(initial || {}) })
  const [network, setNetwork] = React.useState('testnet')
  const [mode, setMode] = React.useState(
    focus === 'wallet' || initial?.configured !== true ? 'create' : 'unlock',
  )
  const [password, setPassword] = React.useState('')
  const [confirmPassword, setConfirmPassword] = React.useState('')
  const [keystore, setKeystore] = React.useState('')
  const [privateKey, setPrivateKey] = React.useState('')
  const [project, setProject] = React.useState('')
  const [plan, setPlan] = React.useState(null)
  const [result, setResult] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState(undefined)
  const [notice, setNotice] = React.useState('')
  const [connected, setConnected] = React.useState(null)
  const [connectError, setConnectError] = React.useState('')
  const [connectedBalance, setConnectedBalance] = React.useState(null)
  const [faucet, setFaucet] = React.useState({ state: 'idle' })
  const [faucetTarget, setFaucetTarget] = React.useState('deploy')
  const [keystoreDocument, setKeystoreDocument] = React.useState(null)
  const faucetFlow = React.useRef({ id: 0, controller: null })
  const injectedWatcher = React.useRef(null)
  const connectionId = React.useRef(0)

  const refresh = async () => {
    try {
      const value = await loadWallet(network)
      const next = { ...WALLET_EMPTY, ...value }
      setWallet(next)
      setError(undefined)
      return next
    } catch (failure) {
      setError(failureText(failure, 'The wallet is unavailable.'))
      return undefined
    }
  }

  React.useEffect(() => {
    void refresh()
  }, [network])

  React.useEffect(() => {
    if (wallet.configured) setMode('unlock')
  }, [wallet.configured])

  React.useEffect(() => {
    const tenantNetwork = wallet.tenant?.network
    if (['devnet', 'testnet', 'mainnet'].includes(tenantNetwork) && tenantNetwork !== network) {
      // A tenant network change is a reset boundary: stale faucet, plan and balance state
      // from the previous network must not survive it.
      cancelFaucet()
      setNetwork(tenantNetwork)
      setPlan(null)
      setResult(null)
      setFaucet({ state: 'idle' })
      setConnectedBalance(null)
      setFaucetTarget('deploy')
    }
  }, [wallet.tenant?.network])

  const run = async (action, success) => {
    setBusy(true)
    setError(undefined)
    try {
      await action()
      setNotice(success)
      setPassword('')
      setConfirmPassword('')
      setPrivateKey('')
      setKeystore('')
      const next = await refresh()
      if (onChanged) onChanged(next)
    } catch (failure) {
      setError(failureText(failure, 'The wallet action failed.'))
    } finally {
      setBusy(false)
    }
  }

  const connectedRefreshId = React.useRef(0)
  const refreshConnected = async () => {
    if (!connected?.address) return
    const id = connectedRefreshId.current + 1
    connectedRefreshId.current = id
    try {
      const value = await loadAddressBalance(network, connected.address)
      if (connectedRefreshId.current !== id) return
      setConnectedBalance(value)
    } catch (failure) {
      if (connectedRefreshId.current !== id) return
      setConnectedBalance({ error: failureText(failure, 'Balance unavailable.') })
    }
  }

  React.useEffect(() => {
    void refreshConnected()
  }, [network, connected?.address])

  const connectBrowserWallet = async (selected) => {
    setConnectError('')
    const detected = selected?.provider
      ? { provider: selected.provider, kind: selected.kind }
      : pickInjectedProvider(globalThis)
    if (!detected) {
      setConnectError(
        'No MetaMask or Brave Wallet was detected. Install one, or create a test wallet below.',
      )
      return
    }
    try {
      const ethAddress = await requestInjectedAccounts(detected.provider)
      const value = await connectWalletAddress(ethAddress)
      const id = connectionId.current + 1
      connectionId.current = id
      setConnected({
        ethAddress: value.ethAddress || ethAddress,
        address: value.address,
        kind: detected.kind,
      })
      setConnectedBalance(null)
      if (typeof injectedWatcher.current === 'function') injectedWatcher.current()
      injectedWatcher.current = watchInjectedProvider(detected.provider, {
        onAccountsChanged: (accounts) => {
          if (connectionId.current !== id) return
          if (!accounts.length) {
            disconnectBrowserWallet()
            return
          }
          const nextEth = String(accounts[0]).toLowerCase()
          void connectWalletAddress(nextEth)
            .then((next) => {
              if (connectionId.current !== id) return
              setConnected({
                ethAddress: next.ethAddress || nextEth,
                address: next.address,
                kind: detected.kind,
              })
            })
            .catch((failure) => {
              if (connectionId.current === id) {
                setConnectError(failureText(failure, 'The browser wallet account changed.'))
              }
            })
        },
        onChainChanged: () => {
          if (connectionId.current === id) {
            setConnectError(
              'The browser wallet changed its EVM chain. The rholo network selector is separate.',
            )
          }
        },
      })
    } catch (failure) {
      setConnectError(failureText(failure, 'The browser wallet could not be connected.'))
    }
  }

  const disconnectBrowserWallet = () => {
    connectionId.current += 1
    if (typeof injectedWatcher.current === 'function') injectedWatcher.current()
    injectedWatcher.current = null
    setConnected(null)
    setConnectedBalance(null)
    setConnectError('')
  }

  React.useEffect(
    () => () => {
      if (typeof injectedWatcher.current === 'function') injectedWatcher.current()
      injectedWatcher.current = null
    },
    [],
  )

  const cancelFaucet = () => {
    faucetFlow.current.controller?.abort()
    faucetFlow.current.id += 1
    setFaucet({ state: 'cancelled' })
  }

  const startFaucet = async ({ request, readBalance, baselineDrops }) => {
    const id = faucetFlow.current.id + 1
    faucetFlow.current.id = id
    faucetFlow.current.controller?.abort()
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    faucetFlow.current.controller = controller
    const result = await runFaucetFlow({
      request,
      readBalance,
      baselineDrops: Number(baselineDrops) || 0,
      signal: controller?.signal,
      onState: (next) => {
        if (faucetFlow.current.id === id) setFaucet(next)
      },
    })
    if (faucetFlow.current.id === id) {
      setFaucet((current) => (current.state === 'idle' ? { state: result.state } : current))
      if (result.state === 'funded') {
        void refresh()
        void refreshConnected()
      }
    }
    return result
  }

  const faucetConnected = () => {
    if (!connected?.address) return undefined
    setFaucetTarget('connected')
    return startFaucet({
      request: (signal) => fundAddress(network, connected.address, signal),
      readBalance: async () =>
        (await loadAddressBalance(network, connected.address)).balanceDrops,
      baselineDrops: Number(connectedBalance?.balanceDrops) || 0,
    })
  }

  const createTestWallet = async () => {
    if (password.length < 8) {
      setError('Use at least 8 characters for the wallet password.')
      return
    }
    if (password !== confirmPassword) {
      setError('The wallet passwords do not match.')
      return
    }
    setBusy(true)
    setError(undefined)
    setNotice('')
    let downloaded = false
    let saveResult = null
    try {
      const created = await walletPost('/wallet/create', { password })
      let backup = null
      try {
        const exported = await exportKeystore()
        backup = {
          document: exported.document,
          filename: exported.filename || `rhobuilder-${created.address}.json`,
        }
        setKeystoreDocument(backup)
        saveResult = await saveKeystoreDocument(backup.document, backup.filename)
        downloaded = saveResult.ok
      } catch (failure) {
        setNotice(
          `Wallet created, but the keystore backup failed: ${failureText(failure, 'export failed')}`,
        )
      }
      setPassword('')
      setConfirmPassword('')
      const next = await refresh()
      if (!backup) {
        if (onChanged) onChanged(next)
        setBusy(false)
        return
      }
      if (!downloaded) {
        if (onChanged) onChanged(next)
        setNotice(
          saveResult?.cancelled
            ? 'Keystore save cancelled. Use Download encrypted keystore before requesting test REV.'
            : 'Wallet created. Use Download encrypted keystore before requesting test REV.',
        )
        setBusy(false)
        return
      }
      setNotice(
        saveResult?.saved
          ? 'Keystore saved. Requesting test REV…'
          : 'Keystore backup download requested. Requesting test REV…',
      )
    } catch (failure) {
      setError(failureText(failure, 'The test wallet could not be created.'))
      setBusy(false)
      return
    }
    setFaucetTarget('deploy')
    setBusy(false)
    await startFaucet({
      request: (signal) =>
        walletPost('/wallet/fund', { network, confirm: true }, { signal }),
      readBalance: async () => (await loadWallet(network)).balance?.balanceDrops ?? 0,
      baselineDrops: 0,
    })
    if (onChanged) {
      onChanged(await loadWallet(network).catch(() => undefined))
    }
  }

  const reDownloadKeystore = async () => {
    setError(undefined)
    setNotice('')
    let backup = keystoreDocument
    if (!backup) {
      try {
        const exported = await exportKeystore()
        backup = {
          document: exported.document,
          filename: exported.filename || 'rhobuilder-keystore.json',
        }
        setKeystoreDocument(backup)
      } catch (failure) {
        setError(failureText(failure, 'The keystore export failed.'))
        return
      }
    }
    const saved = await saveKeystoreDocument(backup.document, backup.filename)
    if (!saved.ok) {
      setError(
        saved.cancelled
          ? 'Keystore save cancelled.'
          : saved.error || 'The keystore could not be saved.',
      )
    } else if (saved.unverified) {
      setNotice('Keystore backup download requested. Use the button if the file did not appear.')
    } else {
      setNotice('Keystore saved.')
    }
  }

  const create = () => {
    if (password.length < 8) {
      setError('Use at least 8 characters for the wallet password.')
      return
    }
    if (password !== confirmPassword) {
      setError('The wallet passwords do not match.')
      return
    }
    return run(
      () => walletPost('/wallet/create', { password }),
      'Wallet created. Back up the local wallet file; the password is not stored.',
    )
  }

  const importWallet = () => {
    if (!password) {
      setError('Enter the password that will protect the wallet.')
      return
    }
    const body = { password }
    if (keystore.trim()) {
      try {
        body.keystore = JSON.parse(keystore)
      } catch {
        setError('The keystore is not valid JSON.')
        return
      }
    } else if (privateKey.trim()) {
      body.privateKey = privateKey.trim()
    } else {
      setError('Choose a keystore file or paste a private key.')
      return
    }
    return run(
      () => walletPost('/wallet/import', body),
      'Wallet imported and encrypted locally.',
    )
  }

  const importIncoming = () => {
    if (!password) {
      setError('Enter the studio wallet password you chose at sign-in.')
      return
    }
    return run(
      () => walletPost('/wallet/import-incoming', { password }),
      'Sign-in key imported. This same REV key now signs your studio deploys.',
    )
  }

  const unlock = () => {
    if (!password) {
      setError('Enter the wallet password.')
      return
    }
    return run(() => walletPost('/wallet/unlock', { password }), 'Wallet unlocked for this session.')
  }

  const lock = () => run(() => walletPost('/wallet/lock', {}), 'Wallet locked.')
  const fund = () => {
    setFaucetTarget('deploy')
    return startFaucet({
      request: (signal) =>
        walletPost('/wallet/fund', { network, confirm: true }, { signal }),
      readBalance: async () => (await loadWallet(network)).balance?.balanceDrops ?? 0,
      baselineDrops: Number(wallet.balance?.balanceDrops) || 0,
    })
  }
  const retryFaucet = () => {
    if (faucetTarget === 'connected' && connected) return faucetConnected()
    return fund()
  }
  const planDeploy = () => {
    if (!project.trim()) {
      setError('Enter the project path inside the workspace.')
      return
    }
    setPlan(null)
    setResult(null)
    return run(async () => {
      const value = await walletPost('/wallet/deploy-plan', { project: project.trim(), network })
      setPlan(value)
    }, 'Deploy plan ready. Review it before executing.')
  }
  const executeDeploy = () => {
    if (!plan) {
      setError('Plan the deploy first.')
      return
    }
    return run(async () => {
      const value = await walletPost('/wallet/deploy', {
        project: project.trim(),
        network,
        confirm: true,
      })
      setResult(value)
      setPlan(null)
    }, 'Deploy submitted. Track it in the CLI or on-chain.')
  }

  const selected = wallet.networks?.find((item) => item.name === network)
  const disabledNetwork = selected && (selected.deploy === 'refused' || selected.status === 'unavailable')
  const faucetActive = ['requesting', 'accepted', 'waiting'].includes(faucet.state)
  const injectedCandidates = (() => {
    const seen = new Set()
    return injectedProviderCandidates(globalThis)
      .map((provider) => ({ provider, kind: injectedProviderKind(provider) }))
      .filter((item) => {
        if (seen.has(item.kind)) return false
        seen.add(item.kind)
        return true
      })
  })()
  const unlocked = wallet.configured && !wallet.locked
  const field = {
    width: '100%',
    boxSizing: 'border-box',
    padding: '8px 10px',
    borderRadius: 8,
    border: `1px solid ${BORDER}`,
    background: 'transparent',
    color: 'inherit',
    fontSize: 13,
  }
  const action = (label, onClick, primary = false, disabled = false) =>
    h(
      'button',
      {
        type: 'button',
        disabled: disabled || busy,
        onClick,
        style: {
          ...BUTTON,
          ...(primary ? { background: BRAND, color: '#ffffff', borderColor: BRAND } : {}),
          opacity: disabled || busy ? 0.6 : 1,
        },
      },
      label,
    )

  return h(
    Card,
    {
      title: 'Deploy wallet',
      subtitle: compact
        ? 'Your REV wallet stays encrypted on this machine; the password is only held for this session.'
        : 'REV for testnet deploys. The encrypted wallet stays local; the password is never stored.',
    },
    error &&
      h(
        'p',
        { role: 'alert', style: { color: ERROR, margin: '6px 0 0', fontSize: 13, ...WRAP_TEXT } },
        error,
      ),
    notice &&
      h('p', { style: { color: OK, margin: '6px 0 0', fontSize: 13 } }, notice),
    (wallet.networks || []).length > 0 &&
      h(
        'div',
        {
          style: {
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            flexWrap: 'wrap',
            marginTop: 8,
          },
        },
        h('span', { style: { ...MUTED_TEXT, fontSize: 12 } }, 'rholo network'),
        h(
          'select',
          {
            'aria-label': 'rholo network',
            value: network,
            onChange: (event) => {
              cancelFaucet()
              setNetwork(event.target.value)
              setPlan(null)
              setResult(null)
              setFaucet({ state: 'idle' })
              setConnectedBalance(null)
              setFaucetTarget('deploy')
            },
            style: { ...field, flex: '0 1 160px' },
          },
          (wallet.networks || []).map((item) =>
            h(
              'option',
              {
                key: item.name,
                value: item.name,
                disabled: item.deploy === 'refused' || item.status === 'unavailable',
                title:
                  item.deploy === 'refused'
                    ? item.reason || 'Deploys are refused on this network.'
                    : item.status === 'unavailable'
                      ? 'This network is unavailable in the current profile.'
                      : undefined,
              },
              `${item.name}${item.status === 'unavailable' ? ' (unavailable)' : ''}`,
            ),
          ),
        ),
      ),
    h(
      'div',
      {
        style: {
          display: 'grid',
          gap: 8,
          marginTop: 8,
          padding: 10,
          borderRadius: 8,
          border: `1px solid ${BORDER}`,
        },
      },
      h(
        'div',
        { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
        h('strong', { style: { fontSize: 13 } }, 'Connected wallet (read-only)'),
        connected && h(Badge, { tone: 'ok' }, injectedProviderLabel(connected.kind)),
      ),
      connected
        ? h(
            'div',
            { style: { display: 'grid', gap: 6 } },
            h(
              'p',
              { style: { ...MUTED_TEXT, margin: 0, fontSize: 12 } },
              `Ethereum ${connected.ethAddress}`,
            ),
            h(
              'code',
              { style: { fontSize: 12, wordBreak: 'break-all' } },
              connected.address,
            ),
            h(CopyButton, {
              text: connected.address,
              label: 'Copy REV address',
              style: { ...BUTTON, padding: '4px 8px', fontSize: 12 },
            }),
            h(
              'p',
              { style: { margin: 0, fontSize: 13 } },
              connectedBalance?.balanceDrops != null
                ? `${connectedBalance.balanceRev} REV`
                : connectedBalance?.error || 'Balance loading…',
            ),
            h(
              'div',
              { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
              network === 'testnet' &&
                action(
                  'Request testnet faucet',
                  faucetConnected,
                  false,
                  busy || faucetActive,
                ),
              network === 'devnet' &&
                h(
                  'span',
                  { style: { ...MUTED_TEXT, fontSize: 12, alignSelf: 'center' } },
                  'Devnet funding needs the deploy wallet.',
                ),
              action('Disconnect', disconnectBrowserWallet),
            ),
            h(
              'p',
              { style: { ...MUTED_TEXT, margin: 0, fontSize: 11 } },
              'Connected wallets can view identity, balance and request test REV. MetaMask and Brave cannot sign rholo deploys or move REV.',
            ),
          )
        : h(
            'div',
            { style: { display: 'grid', gap: 6 } },
            h(
              'p',
              { style: { ...MUTED_TEXT, margin: 0, fontSize: 12 } },
              'Connect MetaMask or Brave Wallet to see the matching rholo address and balance. This is read-only; the extension cannot sign rholo deploys.',
            ),
            h(
              'div',
              { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
              injectedCandidates.length > 0
                ? injectedCandidates.map((item) =>
                    action(
                      `Connect ${injectedProviderLabel(item.kind)}`,
                      () => connectBrowserWallet(item),
                    ),
                  )
                : action('Connect MetaMask or Brave Wallet', () => connectBrowserWallet()),
            ),
          ),
      connectError &&
        h(
          'p',
          {
            role: 'alert',
            style: { color: ERROR, margin: 0, fontSize: 12, ...WRAP_TEXT },
          },
          connectError,
        ),
    ),
    faucet.state !== 'idle' &&
      h(
        'div',
        {
          role: 'status',
          'aria-live': 'polite',
          style: {
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            flexWrap: 'wrap',
            marginTop: 8,
            padding: 8,
            borderRadius: 8,
            border: `1px solid ${BORDER}`,
          },
        },
        h('span', { style: { fontSize: 12 } }, faucetCopy(faucet.state, faucet)),
        (faucet.state === 'requesting' ||
          faucet.state === 'accepted' ||
          faucet.state === 'waiting') &&
          h('button', { type: 'button', style: BUTTON, onClick: cancelFaucet }, 'Cancel'),
        (faucet.state === 'timeout' ||
          faucet.state === 'rate_limited' ||
          faucet.state === 'refused') &&
          h('button', { type: 'button', style: BUTTON, onClick: retryFaucet }, 'Retry'),
      ),
    wallet.tenant?.address &&
      h(
        'p',
        { style: { ...MUTED_TEXT, ...WRAP_TEXT, margin: '6px 0 0', fontSize: 12 } },
        `Signed in as ${wallet.tenant.address}${wallet.tenant.network ? ` on ${wallet.tenant.network}` : ''}.`,
      ),
    wallet.tenant?.network &&
      !['devnet', 'testnet', 'mainnet'].includes(wallet.tenant.network) &&
      h(
        'p',
        { style: { ...MUTED_TEXT, margin: 0, fontSize: 12 } },
        `Studio deploys support devnet, testnet and mainnet; the tenant is signed in on ${wallet.tenant.network}.`,
      ),
    wallet.incoming &&
      wallet.locked &&
      h(
        'div',
        {
          style: {
            display: 'grid',
            gap: 8,
            marginTop: 8,
            padding: 10,
            borderRadius: 8,
            border: `1px solid ${BORDER}`,
            background: 'rgba(15,118,110,0.06)',
          },
        },
        h(Badge, { tone: 'ok' }, 'Sign-in key ready'),
        h(
          'p',
          { style: { margin: 0, fontSize: 13 } },
          'Use the REV key you signed in with. The sign-in host stored only an encrypted copy; enter the studio wallet password you chose at sign-in.',
        ),
        h(
          'div',
          { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
          h('input', {
            type: 'password',
            'aria-label': 'Studio wallet password',
            autoComplete: 'current-password',
            autoFocus: focus === 'wallet',
            placeholder: 'Studio wallet password',
            value: password,
            onChange: (event) => setPassword(event.target.value),
            style: { ...field, flex: '1 1 180px' },
          }),
          action('Import sign-in key', importIncoming, true),
        ),
        h(
          'p',
          { style: { ...MUTED_TEXT, margin: 0, fontSize: 11 } },
          'Use a different key only if you deliberately want a separate deploy wallet; it needs its own REV funding.',
        ),
      ),
    wallet.configured
      ? h(
          'div',
          { style: { display: 'grid', gap: 8, marginTop: 8 } },
          h(
            'div',
            { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            h(Badge, { tone: unlocked ? 'ok' : 'warn' }, unlocked ? 'Unlocked' : 'Locked'),
            unlocked &&
              h('code', { style: { fontSize: 12, wordBreak: 'break-all' } }, wallet.address),
            unlocked &&
              wallet.address &&
              h(CopyButton, {
                text: wallet.address,
                label: 'Copy address',
                style: { ...BUTTON, padding: '4px 8px', fontSize: 12 },
              }),
          ),
          wallet.locked &&
            h(
              'p',
              { style: { ...MUTED_TEXT, margin: 0, fontSize: 12 } },
              'Unlock to verify and display the deployer address.',
            ),
          wallet.locked &&
            h(
              'div',
              { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
              h('input', {
                type: 'password',
                'aria-label': 'Wallet password',
                autoComplete: 'current-password',
                autoFocus: focus === 'wallet',
                placeholder: 'Wallet password',
                value: password,
                onChange: (event) => setPassword(event.target.value),
                style: { ...field, flex: '1 1 180px' },
              }),
              action('Unlock', unlock, true),
            ),
          unlocked &&
            h(
              'div',
              { style: { display: 'grid', gap: 8 } },
              h(
                'div',
                { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                h(
                  'strong',
                  { style: { fontSize: 14 } },
                  wallet.balance
                    ? `${wallet.balance.balanceRev} REV`
                    : disabledNetwork
                      ? selected.reason || 'Unavailable'
                      : wallet.balanceError || 'Balance unavailable',
                ),
                action('Refresh balance', () => refresh()),
                action('Lock', lock),
              ),
              !disabledNetwork &&
                h(
                  'div',
                  { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                  action(
                    network === 'devnet' ? 'Fund from devnet validator' : 'Request testnet faucet',
                    fund,
                    false,
                    busy || faucetActive,
                  ),
                  h(
                    'span',
                    { style: { ...MUTED_TEXT, fontSize: 12, alignSelf: 'center' } },
                    network === 'devnet'
                      ? '10 REV from the local validator.'
                      : 'One public faucet drip (0.3 REV) per address.',
                  ),
                ),
              !disabledNetwork &&
                !compact &&
                h(
                  'div',
                  { style: { display: 'grid', gap: 8, marginTop: 4 } },
                  h(
                    'div',
                    { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                    h('input', {
                      type: 'text',
                      'aria-label': 'Project path inside the workspace',
                      placeholder: 'Project path inside the workspace (for example designs/booking)',
                      value: project,
                      onChange: (event) => {
                        setProject(event.target.value)
                        setPlan(null)
                        setResult(null)
                      },
                      style: { ...field, flex: '1 1 260px' },
                    }),
                    action('Plan deploy', planDeploy),
                    action('Execute deploy', executeDeploy, true, !plan),
                  ),
                  plan &&
                    h(
                      'div',
                      { style: { display: 'grid', gap: 4 } },
                      h(
                        'p',
                        { style: { ...MUTED_TEXT, margin: 0, fontSize: 12 } },
                        plan.schema
                          ? `Plan ${plan.planDigest || ''} ready for ${network}. Review the plan before executing.`
                          : 'Plan ready.',
                      ),
                      h(
                        'pre',
                        {
                          style: {
                            margin: 0,
                            maxHeight: 160,
                            overflow: 'auto',
                            padding: 8,
                            borderRadius: 8,
                            border: `1px solid ${BORDER}`,
                            fontSize: 11,
                          },
                        },
                        JSON.stringify(plan.preview || plan, null, 2),
                      ),
                    ),
                  result &&
                    h(
                      'p',
                      { style: { color: OK, margin: 0, fontSize: 12 } },
                      result.status ? `Deploy ${result.status}.` : 'Deploy submitted.',
                    ),
                ),
            ),
        )
      : h(
          'div',
          { style: { display: 'grid', gap: 8, marginTop: 8 } },
          h(
            'div',
            { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
            action('Create wallet', () => setMode('create')),
            action('Import wallet', () => setMode('import')),
          ),
          mode === 'create' &&
            h(
              'div',
              { style: { display: 'grid', gap: 8 } },
              h('input', {
                type: 'password',
                'aria-label': 'New wallet password',
                autoComplete: 'new-password',
                autoFocus: focus === 'wallet',
                placeholder: 'Password (at least 8 characters)',
                value: password,
                onChange: (event) => setPassword(event.target.value),
                style: field,
              }),
              h('input', {
                type: 'password',
                'aria-label': 'Confirm wallet password',
                autoComplete: 'new-password',
                placeholder: 'Confirm password',
                value: confirmPassword,
                onChange: (event) => setConfirmPassword(event.target.value),
                style: field,
              }),
              action(
                'Create test wallet & get test REV',
                createTestWallet,
                true,
                busy || faucetActive,
              ),
              h(
                'p',
                { style: { ...MUTED_TEXT, margin: 0, fontSize: 11 } },
                'A V3 keystore backup downloads before the faucet request. The keystore uses this password; without it the backup is useless.',
              ),
            ),
          mode === 'import' &&
            h(
              'div',
              { style: { display: 'grid', gap: 8 } },
              h('input', {
                type: 'file',
                'aria-label': 'Keystore file',
                accept: '.json,application/json',
                onChange: (event) => {
                  const file = event.target.files && event.target.files[0]
                  if (file) {
                    void file
                      .text()
                      .then(setKeystore)
                      .catch(() => setError('The keystore file could not be read.'))
                  }
                },
                style: { fontSize: 12 },
              }),
              h('textarea', {
                rows: 3,
                'aria-label': 'Keystore JSON',
                placeholder: 'Or paste an RWallet/MetaMask v3 keystore JSON',
                value: keystore,
                onChange: (event) => setKeystore(event.target.value),
                style: { ...field, fontFamily: 'monospace', fontSize: 11 },
              }),
              h('input', {
                type: 'password',
                'aria-label': 'Private key',
                autoComplete: 'off',
                placeholder: 'Or paste a private key (hex)',
                value: privateKey,
                onChange: (event) => setPrivateKey(event.target.value),
                style: field,
              }),
              h('input', {
                type: 'password',
                'aria-label': 'Keystore password',
                autoComplete: 'off',
                placeholder: 'Keystore password (also protects the local wallet)',
                value: password,
                onChange: (event) => setPassword(event.target.value),
                style: field,
              }),
              action('Import and encrypt', importWallet, true),
            ),
        ),
    (keystoreDocument || (wallet.configured && !wallet.locked)) &&
      h(
        'div',
        {
          style: {
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            flexWrap: 'wrap',
            marginTop: 8,
          },
        },
        action('Download encrypted keystore', reDownloadKeystore),
        keystoreDocument &&
          h(
            'span',
            { style: { ...MUTED_TEXT, fontSize: 11 } },
            keystoreDocument.filename,
          ),
      ),
    h(
      'p',
      { style: { ...MUTED_TEXT, margin: '10px 0 0', fontSize: 11 } },
      'The wallet is stored encrypted (mode 0600) under the workspace. The password is held only in this session and is never written, logged or returned.',
    ),
  )
}

function ProvidersEmptyDialog({
  ctx,
  error,
  wallet,
  walletMissing = false,
  focus = 'provider',
  showProvider = true,
  walletDismissed = false,
  onRetry,
  onSkipProvider,
  onClose,
  onSkipWallet,
  onWalletChanged,
}) {
  const focusRef = useDialogFocus({ onClose })
  return h(
    'div',
    {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Finish studio setup',
      ref: focusRef,
      tabIndex: -1,
      style: {
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'grid',
        placeItems: 'center',
        padding: 18,
        background: 'rgba(11,18,32,0.48)',
      },
    },
    h(
      'div',
      {
        style: {
          ...CARD,
          width: '100%',
          maxWidth: 560,
          maxHeight: '90vh',
          overflow: 'auto',
          display: 'grid',
          gap: 10,
        },
      },
      h('h2', { style: { margin: 0, fontSize: 18 } }, 'Finish studio setup'),
      h(
        'p',
        { style: { ...MUTED_TEXT, margin: 0 } },
        'Two independent paths: connect an AI model provider with an API key, and set up a crypto wallet. The provider declarations failed to load, but the wallet path below still works. You can skip either path.',
      ),
      showProvider &&
        h(
        'div',
        {
          style: {
            display: 'grid',
            gap: 8,
            padding: 10,
            borderRadius: 8,
            border: `1px solid ${BORDER}`,
          },
        },
        h(Badge, { tone: 'warn' }, 'AI provider (API key)'),
        h(
          'p',
          { role: 'alert', style: { color: ERROR, margin: 0, fontSize: 12, ...WRAP_TEXT } },
          error || 'Provider declarations could not load.',
        ),
        h(
          'div',
          { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
          h('button', { type: 'button', style: BUTTON, onClick: onRetry }, 'Retry provider declarations'),
          onSkipProvider &&
            h(
              'button',
              { type: 'button', style: BUTTON, onClick: onSkipProvider },
              'Skip provider for now',
            ),
          onClose &&
            h(
              'button',
              { type: 'button', style: BUTTON, onClick: onClose },
              'Close',
            ),
        ),
      ),
      !walletDismissed &&
        h(WalletCard, {
          ctx,
          compact: true,
          initial: wallet,
          focus,
          onChanged: onWalletChanged,
        }),
      !walletDismissed &&
        onSkipWallet &&
        h(
          'button',
          { type: 'button', style: BUTTON, onClick: onSkipWallet },
          'Skip wallet for now',
        ),
      !walletDismissed &&
        walletMissing &&
        h(
          'p',
          { style: { ...MUTED_TEXT, margin: 0, fontSize: 11 } },
          'Deploy is optional now; readiness keeps a wallet warning until one exists.',
        ),
    ),
  )
}

function SetupDialog({
  ctx,
  providers,
  provider,
  keyValue,
  keyConfigured,
  endpoint,
  customEndpoint,
  model,
  busy,
  error,
  notice,
  title = 'Connect a model provider',
  subtitle,
  browserCredentials = false,
  sections = ['provider', 'wallet'],
  probeError,
  describeError,
  wallet,
  walletMissing: pendingWallet = false,
  focus = 'provider',
  onProvider,
  onKey,
  onEndpoint,
  onToggleEndpoint,
  onModel,
  onSubmit,
  onClose,
  onRetry,
  onSkip,
  onSkipProvider,
  onSkipWallet,
  onWalletChanged,
}) {
  const providerVisible = sections.includes('provider')
  const walletVisible = sections.includes('wallet')
  const focusRef = useDialogFocus({ onClose })
  return h(
    'div',
    {
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': title,
      ref: focusRef,
      tabIndex: -1,
      style: {
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'grid',
        placeItems: 'center',
        padding: 18,
        background: 'rgba(11,18,32,0.48)',
      },
    },
    h(
      'div',
      { style: { display: 'grid', gap: 12, width: '100%', maxWidth: 560, maxHeight: '90vh', overflow: 'auto' } },
      h(
        'div',
        { style: CARD },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'start' } },
          h('h2', { style: { margin: 0, fontSize: 18 } }, title),
          onClose &&
            h(
              'button',
              { type: 'button', style: { ...BUTTON, marginTop: 0 }, onClick: onClose },
              'Close',
            ),
        ),
        subtitle &&
          h('p', { style: { ...MUTED_TEXT, margin: '6px 0 12px' } }, subtitle),
        notice &&
          h(
            'p',
            { role: 'status', style: { color: OK, fontSize: 12, margin: '0 0 12px' } },
            notice,
          ),
        probeError &&
          h(
            'p',
            { style: { color: ERROR, fontSize: 12, margin: '0 0 12px' } },
            probeError,
            ' ',
            onRetry &&
              h(
                'button',
                { type: 'button', style: { ...BUTTON, marginTop: 0 }, onClick: onRetry },
                'Retry',
              ),
          ),
        providerVisible &&
          h(
            'div',
            { style: { display: 'grid', gap: 0 } },
            h(
              'div',
              {
                role: 'group',
                'aria-label': 'Provider',
                style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 },
              },
              providers.map((item) =>
                h(
                  'button',
                  {
                    key: item.slug,
                    type: 'button',
                    onClick: () => onProvider(item.slug),
                    style: {
                      ...BUTTON,
                      marginTop: 0,
                      padding: '10px 12px',
                      textAlign: 'left',
                      borderColor: item.slug === provider?.slug ? BRAND : BORDER,
                      background:
                        item.slug === provider?.slug ? 'rgba(15,118,110,0.08)' : SOFT,
                    },
                  },
                  h('strong', { style: { display: 'block', fontSize: 13 } }, item.label),
                  h('span', { style: { color: MUTED, fontSize: 11 } }, item.defaultModel || 'custom'),
                ),
              ),
            ),
            h(
              'label',
              { style: LABEL },
              'API key',
              error === KEY_REQUIRED_ERROR &&
                h('span', { style: { display: 'block', color: ERROR, fontSize: 12, marginTop: 2 } }, error),
              h('input', {
                style: FIELD,
                type: 'password',
                autoComplete: 'new-password',
                placeholder: keyConfigured ? 'A key is already stored; leave blank to keep it' : 'Paste the provider key',
                value: keyValue,
                onChange: (event) => onKey(event.target.value),
              }),
            ),
            describeError &&
              h(
                'p',
                { style: { color: WARN, fontSize: 12, margin: '6px 0 0' } },
                describeError,
              ),
            h(
              'label',
              { style: LABEL },
              'Endpoint',
              customEndpoint || !provider?.baseURL
                ? h('input', {
                    style: FIELD,
                    value: endpoint,
                    onChange: (event) => onEndpoint(event.target.value),
                    placeholder: 'https://api.example.com/v1',
                  })
                : h(
                    'div',
                    { style: { display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 } },
                    h('code', { style: { ...CODE, margin: 0, flex: 1 } }, provider.baseURL),
                    h('button', { type: 'button', style: BUTTON, onClick: onToggleEndpoint }, 'Change'),
                  ),
            ),
            provider?.slug === 'custom' &&
              h(
                'div',
                { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 } },
                h(
                  'label',
                  { style: LABEL },
                  'Model id',
                  h('input', {
                    style: FIELD,
                    value: model,
                    onChange: (event) => onModel(event.target.value),
                    placeholder: 'model-id',
                  }),
                ),
                h(
                  'div',
                  { style: LABEL },
                  'API',
                  h(
                    'code',
                    { style: { ...CODE, margin: 0, display: 'block' } },
                    provider.api || 'openai-completions',
                  ),
                ),
              ),
            error &&
              error !== KEY_REQUIRED_ERROR &&
              h(
                'p',
                { role: 'alert', style: { color: ERROR, fontSize: 12, margin: '10px 0 0', ...WRAP_TEXT } },
                error,
              ),
            h(
              'button',
              {
                type: 'button',
                style: {
                  ...BUTTON,
                  marginTop: 14,
                  width: '100%',
                  padding: '9px 12px',
                  background: BRAND,
                  color: '#ffffff',
                  borderColor: BRAND,
                  opacity: busy ? 0.6 : 1,
                },
                disabled: busy,
                onClick: onSubmit,
              },
              providerActionLabel(provider, keyConfigured, busy),
            ),
            onSkipProvider &&
              h(
                'button',
                { type: 'button', style: { ...BUTTON, marginTop: 8 }, onClick: onSkipProvider },
                'Skip provider for now',
              ),
            h(
              'p',
              { style: { ...MUTED_TEXT, margin: '10px 0 0', fontSize: 11 } },
              browserCredentials
                ? 'The key stays in this browser (localStorage) and is sent to the host in memory only. It is never logged or returned by the studio API.'
                : 'The key goes to this instance\'s DSH credential store (mode 0600). It is never logged or returned by the studio API.',
            ),
          ),
      ),
      walletVisible &&
        h(
          'div',
          { style: { display: 'grid', gap: 8 } },
          h(WalletCard, {
            ctx,
            compact: true,
            initial: wallet,
            focus,
            onChanged: onWalletChanged,
          }),
          onSkipWallet &&
            h(
              'button',
              { type: 'button', style: BUTTON, onClick: onSkipWallet },
              'Skip wallet for now',
            ),
          pendingWallet &&
            h(
              'p',
              { style: { ...MUTED_TEXT, margin: 0, fontSize: 11 } },
              'Deploy is optional now; readiness keeps a wallet warning until one exists.',
            ),
        ),
    ),
  )
}

function SettingsTitle() {
  return 'DeepSeek Settings'
}

function ExampleCard({ example }) {
  const [plan, setPlan] = React.useState({ status: 'idle' })
  const planScaffold = () => {
    setPlan({ status: 'loading' })
    studioFetch(
      `/rhobuilder/api/scaffold-plan?design=${encodeURIComponent(example.file)}&template=headless`,
    )
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json()
      })
      .then((value) => setPlan({ status: 'ok', count: value.count }))
      .catch((error) => setPlan({ status: 'error', message: String(error?.message ?? error) }))
  }
  return h(
    'div',
    { style: { borderTop: `1px solid ${BORDER}`, paddingTop: 9 } },
    h('strong', null, example.name),
    h('p', { style: { ...MUTED_TEXT, margin: '3px 0 6px' } }, example.summary),
    h(
      'div',
      { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
      (example.tags ?? []).map((tag) =>
        h(Badge, { key: tag.id, tone: tag.tag === 'new' ? 'warn' : 'neutral' }, `${tag.id}: ${tag.tag}`),
      ),
    ),
    h(
      'div',
      { style: { display: 'flex', gap: 7, flexWrap: 'wrap' } },
      h('button', { type: 'button', style: BUTTON, onClick: planScaffold }, 'Plan scaffold (no writes)'),
      h(CopyButton, {
        text: `Review ${example.file} with rhobuilder-dapp-design and rhobuilder-primitive-reuse. Report reuse/extend/new, then propose the scaffold plan. Do not apply without my explicit confirmation.`,
        label: 'Copy review prompt',
      }),
    ),
    plan.status === 'ok' &&
      h('p', { style: { ...MUTED_TEXT, margin: '7px 0 0' } }, `Plan: ${plan.count} files; no files written.`),
    plan.status === 'loading' && h('p', { style: MUTED_TEXT }, 'Planning…'),
    plan.status === 'error' && h('p', { style: { color: ERROR } }, `Plan failed: ${plan.message}`),
  )
}

function Examples({ examples }) {
  const rows = Array.isArray(examples.value?.examples) ? examples.value.examples : []
  return h(
    Card,
    {
      title: 'Examples',
      subtitle: 'Plan a worked design before asking the chat to apply it.',
    },
    examples.error && h('p', { style: { color: ERROR } }, `Examples: ${examples.error}`),
    rows.length === 0 &&
      !examples.error &&
      h('p', { style: MUTED_TEXT }, 'Examples are unavailable in this installation.'),
    h(
      'div',
      { style: { display: 'grid', gap: 10, marginTop: 8 } },
      rows.map((example) => h(ExampleCard, { key: example.file, example })),
    ),
  )
}

function ProjectRow({ row }) {
  const [plan, setPlan] = React.useState({ state: 'idle' })
  const [load, setLoad] = React.useState({ state: 'idle' })
  const [busy, setBusy] = React.useState(false)
  const inFlight = React.useRef(false)
  const file = row.source === 'workspace' && typeof row.file === 'string' ? row.file : ''
  const loadDesign = () => {
    if (!file || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setLoad({ state: 'loading' })
    studioFetch(`/rhobuilder/api/design-load?path=${encodeURIComponent(file)}`)
      .then((response) => response.json().then((value) => ({ response, value })))
      .then(({ response, value }) => {
        if (!response.ok || !value?.ok) {
          throw new Error(value?.error ?? `HTTP ${response.status}`)
        }
        loadDesignIntoComposer({ path: value.path, design: value.design })
        setLoad({ state: 'loaded' })
      })
      .catch((error) => setLoad({ state: 'error', message: String(error?.message ?? error) }))
      .finally(() => {
        inFlight.current = false
        setBusy(false)
      })
  }
  const planScaffold = () => {
    if (!file || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setPlan({ state: 'loading' })
    studioFetch(
      `/rhobuilder/api/scaffold-plan?designPath=${encodeURIComponent(file)}&template=full`,
    )
      .then((response) => response.json().then((value) => ({ response, value })))
      .then(({ response, value }) => {
        if (!response.ok || value?.ok === false) {
          throw new Error(value?.error ?? `HTTP ${response.status}`)
        }
        setPlan({ state: 'ready', value })
      })
      .catch((error) => setPlan({ state: 'error', message: String(error?.message ?? error) }))
      .finally(() => {
        inFlight.current = false
        setBusy(false)
      })
  }
  return h(
    'div',
    { style: { borderTop: `1px solid ${BORDER}`, paddingTop: 9 } },
    h('strong', null, row.name ?? row.slug),
    h(
      'span',
      { style: { ...MUTED_TEXT, marginLeft: 8 } },
      `${row.source === 'workspace' ? 'saved draft' : 'fixture'} · ${row.file ?? ''}`,
    ),
    h(
      'div',
      { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 5 } },
      (row.badges ?? []).map((badge) =>
        h(
          Badge,
          { key: `${badge.label}-${badge.state}`, tone: statusTone(badge.state) },
          badge.label,
        ),
      ),
    ),
    h(
      'p',
      { style: { ...MUTED_TEXT, margin: '5px 0 0' } },
      (row.badges ?? []).map((badge) => `${badge.label}: ${badge.detail}`).join(' · '),
    ),
    file &&
      h(
        'div',
        { style: { display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center', marginTop: 7 } },
        h(
          'button',
          { type: 'button', style: BUTTON, disabled: busy, onClick: loadDesign },
          'Load into composer',
        ),
        h(
          'button',
          { type: 'button', style: BUTTON, disabled: busy, onClick: planScaffold },
          'Plan scaffold (no writes)',
        ),
        h(CopyButton, { text: file, label: 'Copy path' }),
        load.state === 'loading' && h('span', { role: 'status', style: MUTED_TEXT }, 'Loading…'),
        plan.state === 'loading' && h('span', { role: 'status', style: MUTED_TEXT }, 'Planning…'),
      ),
    load.state === 'loaded' && h('p', { style: MUTED_TEXT }, 'Loaded into the design composer.'),
    load.state === 'error' &&
      h('p', { role: 'alert', style: { color: ERROR } }, `Load failed: ${load.message}`),
    plan.state === 'ready' &&
      h(
        'p',
        { style: MUTED_TEXT },
        `Plan: ${plan.value.count ?? 0} file(s), no writes. ${plan.value.note || ''}`,
      ),
    plan.state === 'error' &&
      h('p', { role: 'alert', style: { color: ERROR } }, `Scaffold plan failed: ${plan.message}`),
  )
}

function ProjectStatus() {
  const status = useApi('/rhobuilder/api/project-status', { projects: [] })
  const rows = Array.isArray(status.value?.projects) ? status.value.projects : []
  return h(
    Card,
    {
      title: 'Project status',
      subtitle:
        'Design, scaffold, tests, model and deployment are separate claims. Not run is not a pass.',
    },
    status.error && h('p', { style: { color: ERROR } }, status.error),
    rows.length === 0 &&
      !status.error &&
      h('p', { style: MUTED_TEXT }, 'No fixture or saved workspace designs are available.'),
    h(
      'div',
      { style: { display: 'grid', gap: 10, marginTop: 8 } },
      rows.map((row) => h(ProjectRow, { key: `${row.source}-${row.slug}`, row })),
    ),
  )
}

function evidenceView(item) {
  const value = item?.value ?? {}
  const apps = []
  if (value.baseline && typeof value.baseline === 'object') {
    for (const [name, app] of Object.entries(value.baseline)) {
      apps.push({
        name,
        commit: String(app?.commit ?? '').slice(0, 12),
        root: app?.root ?? '',
        status: app?.status ?? 'not_run',
        steps: app?.steps ?? 0,
      })
    }
  }
  if (value.app && typeof value.app === 'object') {
    apps.push({
      name: value.app.slug ?? value.app.name ?? 'app',
      commit: String(value.app.commit ?? 'local').slice(0, 12),
      root: value.app.root ?? '',
      status: value.app.status ?? 'not_run',
      steps: value.app.steps ?? 0,
    })
  }
  const suites = Array.isArray(value.suites?.results)
    ? value.suites.results.map((suite) => ({
        name: suite?.suite ?? '?',
        status: suite?.status ?? 'not_run',
        detail: suite?.detail ?? '',
      }))
    : []
  const checks =
    value.checks && typeof value.checks === 'object'
      ? Object.entries(value.checks).map(([name, status]) => ({ name, status: String(status) }))
      : []
  const notes = Array.isArray(value.notes) ? value.notes : value.note ? [value.note] : []
  return {
    file: item?.file ?? 'evidence',
    recordedAt: value.recordedAt ?? '',
    network: value.network ?? value.networkId ?? '',
    apps,
    suites,
    checks,
    notes,
  }
}

function Evidence() {
  const evidence = useApi('/rhobuilder/api/evidence', { evidence: [] })
  const rows = Array.isArray(evidence.value?.evidence) ? evidence.value.evidence : []
  return h(
    Card,
    {
      title: 'Measured evidence',
      subtitle: 'What actually ran, with machine states translated. Evidence is not authority.',
    },
    evidence.error && h('p', { style: { color: ERROR } }, evidence.error),
    rows.length === 0 &&
      !evidence.error &&
      h('p', { style: MUTED_TEXT }, 'No evidence documents are installed.'),
    h(
      'div',
      { style: { display: 'grid', gap: 14, marginTop: 8 } },
      rows.map((item) => {
        const view = evidenceView(item)
        return h(
          'div',
          { key: view.file, style: { borderTop: `1px solid ${BORDER}`, paddingTop: 9 } },
          h('strong', null, view.file),
          h(
            'p',
            { style: { ...MUTED_TEXT, margin: '3px 0 6px' } },
            `${view.network || 'unknown network'} · recorded ${view.recordedAt || 'unknown'}`,
          ),
          h(
            'div',
            { style: { display: 'grid', gap: 5 } },
            view.apps.map((app) =>
              h(
                'div',
                { key: app.name, style: { display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center' } },
                h('strong', null, app.name),
                h(Badge, { tone: statusTone(app.status) }, app.status),
                h('span', { style: MUTED_TEXT }, `${app.steps} step(s)`),
                app.commit && h('span', { style: MUTED_TEXT }, `commit ${app.commit}`),
                app.root &&
                  h(CopyButton, {
                    text: app.root,
                    label: `Copy ${app.root.slice(0, 18)}…`,
                  }),
              ),
            ),
          ),
          view.suites.length > 0 &&
            h(
              'p',
              { style: { ...MUTED_TEXT, margin: '7px 0 0' } },
              `Suites: ${view.suites
                .map((suite) => `${suite.name} ${suite.status}`)
                .join(' · ')}`,
            ),
          view.checks.length > 0 &&
            h(
              'p',
              { style: { ...MUTED_TEXT, margin: '7px 0 0' } },
              `Checks: ${view.checks.map((check) => `${check.name} ${check.status}`).join(' · ')}`,
            ),
          view.notes.map((note, index) =>
            h('p', { key: index, style: { ...MUTED_TEXT, margin: '5px 0 0' } }, note),
          ),
          h(
            'details',
            { style: { marginTop: 8 } },
            h('summary', { style: MUTED_TEXT }, 'Raw JSON'),
            h(
              'pre',
              { style: CODE },
              JSON.stringify(item.value, null, 2).slice(0, 100_000),
            ),
          ),
        )
      }),
    ),
    h(
      'p',
      { style: { ...MUTED_TEXT, marginTop: 10 } },
      'Evidence is a record, not authority. The live check is baseline verify --deep, which re-resolves every root.',
    ),
  )
}

function Preflight() {
  const preflight = useApi('/rhobuilder/api/preflight?network=testnet', { blockers: [] })
  const blockers = Array.isArray(preflight.value?.blockers) ? preflight.value.blockers : []
  return h(
    Card,
    {
      title: 'Testnet campaign',
      subtitle: 'Read-only preflight. Live execution needs a separate explicit approval.',
    },
    preflight.error && h('p', { style: { color: ERROR } }, preflight.error),
    h(
      'div',
      { style: { display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 } },
      h(
        Badge,
        { tone: preflight.error ? 'warn' : blockers.length ? 'warn' : 'ok' },
        preflight.error ? 'blockers unknown' : `${blockers.length} blocker(s)`,
      ),
      h(Badge, { tone: 'neutral' }, 'Live: not run'),
    ),
    blockers.length === 0 &&
      !preflight.error &&
      h('p', { style: MUTED_TEXT }, 'No blockers are recorded; live execution still needs approval.'),
    h(
      'div',
      { style: { display: 'grid', gap: 7, marginTop: 8 } },
      blockers.map((blocker) =>
        h(
          'div',
          { key: `${blocker.kind}-${blocker.detail}`, style: { borderTop: `1px solid ${BORDER}`, paddingTop: 7 } },
          h('strong', null, blocker.kind ?? 'blocker'),
          h('p', { style: { ...MUTED_TEXT, margin: '2px 0 0' } }, blocker.detail ?? ''),
          blocker.hint && h('p', { style: { ...MUTED_TEXT, margin: '2px 0 0' } }, blocker.hint),
        ),
      ),
    ),
    h(
      'p',
      { style: { ...MUTED_TEXT, marginTop: 9 } },
      'Approval checkpoints: campaign approval, pin resolution, faucet spend approval, --allow-live with the identity/plan --confirm token, and manual partial-root reconciliation. This UI never executes any of them.',
    ),
  )
}

function CommandBlock({ text }) {
  return h(
    'div',
    { style: { display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' } },
    h('pre', { style: { ...CODE, flex: '1 1 320px' } }, text),
    h(CopyButton, { text, style: { ...BUTTON, marginTop: 0 } }),
  )
}

function CliHandoff() {
  return h(
    Card,
    {
      title: 'CLI handoff',
      subtitle:
        'Copyable commands for keys, devnet, deploy plans and gated testnet runs. Signing and the live gate stay in the CLI.',
    },
    h('p', { style: { margin: '8px 0 0' } }, 'Inspect, repair and check the local devnet:'),
    h(CommandBlock, {
      text:
        'python3 tools/devnet.py status --json\n' +
        'python3 tools/devnet.py up --execute --consent local-devnet   # recreates a broken devnet; keeps volumes\n' +
        'python3 tools/devnet.py wait --json',
    }),
    h('p', { style: { margin: '10px 0 0' } }, 'Create and fund a devnet ops key:'),
    h(CommandBlock, {
      text:
        'rhobuilder --json baseline keygen --network devnet --out .ops/devnet/keys.json\n' +
        'rhobuilder --json baseline fund --network devnet --keys .ops/devnet/keys.json --execute',
    }),
    h('p', { style: { margin: '10px 0 0' } }, 'Plan, then execute an app deploy (devnet):'),
    h(CommandBlock, {
      text:
        'rhobuilder --json deploy plan --project <dir> --network devnet\n' +
        'rhobuilder --json deploy execute --project <dir> --network devnet --execute --keys .ops/devnet/keys.json',
    }),
    h('p', { style: { margin: '10px 0 0' } }, 'Testnet execution is gated:'),
    h(CommandBlock, {
      text:
        'rhobuilder --json baseline run --network testnet --dry-run\n' +
        '# execute needs --allow-live, a funded key, and the identity+plan --confirm token',
    }),
  )
}

function DocsButton({ href = '/docs', label = 'Docs' } = {}) {
  return h(
    'a',
    {
      href,
      target: '_blank',
      rel: 'noopener noreferrer',
      style: { ...BUTTON, textDecoration: 'none', display: 'inline-block' },
    },
    label,
  )
}

function mergeModes(staticModes, liveModes) {
  const out = { ...(staticModes || {}) }
  for (const [slug, state] of Object.entries(liveModes || {})) {
    out[slug] = { ...(out[slug] || {}), ...state }
  }
  return out
}

function effectiveDefaultMode(preferred, modes) {
  const rows = modes || {}
  // Modes are always selectable; keep the requested mode even when it is degraded.
  return preferred && rows[preferred] ? preferred : Object.keys(rows)[0] || ''
}

// ---------------------------------------------------------------------------------------
// sidebar surfaces: shared status data, pure helpers and the three additive slot components

const SIDEBAR_PATHS = {
  readiness: '/rhobuilder/api/readiness',
  catalog: '/rhobuilder/api/studio/catalog',
  summary: '/rhobuilder/api/summary',
}
const SIDEBAR_LISTENERS = new Set()
const EMPTY_SIDEBAR_SLICE = (value) => ({ value, loading: true, error: null })

let sidebarSlices = {
  readiness: EMPTY_SIDEBAR_SLICE({ checks: [], modes: {}, setupRequired: [] }),
  catalog: EMPTY_SIDEBAR_SLICE({ providers: [], skills: [], modes: {}, defaults: {}, lastMode: '' }),
  summary: EMPTY_SIDEBAR_SLICE({ networks: {} }),
}
let sidebarSnapshotCache = null
let sidebarRefreshPromise = null
let sidebarStarted = false

function publishSidebar() {
  sidebarSnapshotCache = null
  for (const listener of SIDEBAR_LISTENERS) {
    try {
      listener()
    } catch {
      // A detached subscriber must not break the remaining listeners.
    }
  }
}

function withForceRefresh(path, force) {
  if (!force) return path
  return `${path}${path.includes('?') ? '&' : '?'}refresh=1`
}

function sidebarSnapshot() {
  if (sidebarSnapshotCache === null) {
    const forceRefresh = () => sidebarRefresh(true)
    sidebarSnapshotCache = {
      readiness: { ...sidebarSlices.readiness, refresh: forceRefresh },
      catalog: { ...sidebarSlices.catalog, refresh: forceRefresh },
      summary: { ...sidebarSlices.summary, refresh: forceRefresh },
    }
  }
  return sidebarSnapshotCache
}

function sidebarSubscribe(notify) {
  SIDEBAR_LISTENERS.add(notify)
  return () => SIDEBAR_LISTENERS.delete(notify)
}

function sidebarRefresh(force = false) {
  if (sidebarRefreshPromise !== null) return sidebarRefreshPromise
  if (typeof fetch !== 'function') return Promise.resolve(sidebarSnapshot())
  sidebarSlices = {
    readiness: { ...sidebarSlices.readiness, loading: true, error: null },
    catalog: { ...sidebarSlices.catalog, loading: true, error: null },
    summary: { ...sidebarSlices.summary, loading: true, error: null },
  }
  publishSidebar()
  sidebarRefreshPromise = Promise.all(
    Object.entries(SIDEBAR_PATHS).map(([key, path]) =>
      studioFetch(key === 'readiness' ? withForceRefresh(path, force) : path)
        .then((response) => {
          if (!response.ok) throw new Error(`The studio returned HTTP ${response.status}. Reload and try again.`)
          return response.json()
        })
        .then((value) => ({ key, value }))
        .catch((exc) => ({ key, error: String(exc?.message ?? exc) })),
    ),
  ).then((results) => {
    const next = { ...sidebarSlices }
    for (const result of results) {
      const previous = sidebarSlices[result.key]
      next[result.key] = {
        value: result.error ? previous.value : result.value,
        loading: false,
        error: result.error ?? null,
      }
    }
    sidebarSlices = next
    sidebarRefreshPromise = null
    publishSidebar()
    return sidebarSnapshot()
  })
  return sidebarRefreshPromise
}

function useSidebarData() {
  React.useEffect(() => {
    if (sidebarStarted) return
    sidebarStarted = true
    sidebarRefresh()
  }, [])
  return React.useSyncExternalStore(sidebarSubscribe, sidebarSnapshot)
}

function modeNoticeFor(value = {}, selectedMode = '') {
  const modes = value?.modes && typeof value.modes === 'object' ? value.modes : {}
  const state = selectedMode ? modes[selectedMode] : null
  if (!state) return value?.modeNotice || ''
  const label = state.label || selectedMode
  const warnings = Array.isArray(state.warnings)
    ? state.warnings.map((warning) => warning?.name).filter(Boolean)
    : []
  const missing = Array.isArray(state.missing) ? state.missing : []
  const names = warnings.length > 0 ? warnings : missing
  if (names.length === 0) return `${label} selected.`
  return `${label} selected. Warnings: ${names.join(', ')}. Checks that cannot run will report not_run.`
}

function readinessStatus(readiness, selectedMode = '') {
  if (readiness?.error) {
    return {
      state: 'error',
      tone: 'neutral',
      label: 'Unknown',
      detail: `Readiness unavailable: ${readiness.error}`,
    }
  }
  if (readiness?.loading) {
    return { state: 'loading', tone: 'neutral', label: 'Checking...', detail: 'Readiness is loading.' }
  }
  const value = readiness?.value ?? {}
  const setup = Array.isArray(value.setupRequired) ? value.setupRequired : []
  const notice = modeNoticeFor(value, selectedMode || value.selectedMode || '')
  if (value.ok === true) {
    return { state: 'ready', tone: 'ok', label: 'Ready', detail: 'Readiness checks pass.' }
  }
  if (value.status === 'mode_unavailable') {
    return {
      state: 'degraded',
      tone: 'warn',
      label: 'Warnings',
      detail: notice || 'The selected work mode has runtime warnings.',
    }
  }
  if (value.status === 'failed') {
    return {
      state: 'failed',
      tone: 'fail',
      label: 'Checks failed',
      detail: notice || 'One or more readiness checks failed.',
    }
  }
  if (setup.length > 0 || value.status === 'setup_required' || value.status === 'setup') {
    return {
      state: 'setup',
      tone: 'warn',
      label: 'Setup required',
      detail: setup.length > 0 ? `Missing setup: ${setup.join(', ')}.` : notice || 'Some setup checks are not satisfied.',
    }
  }
  if (value.status === 'not_run' || !Array.isArray(value.checks) || value.checks.length === 0) {
    return { state: 'unknown', tone: 'neutral', label: 'Not checked', detail: 'Readiness has not been checked yet.' }
  }
  return {
    state: 'setup',
    tone: 'warn',
    label: 'Setup required',
    detail: notice || 'Some readiness checks are not resolved.',
  }
}

function workModeStatus(catalog, readiness) {
  const unknown = (detail) => ({
    state: 'error',
    tone: 'neutral',
    slug: '',
    label: 'Unknown',
    selectable: true,
    degraded: false,
    missing: [],
    warnings: [],
    detail,
  })
  if (catalog?.error) return unknown(`Work mode unavailable: ${catalog.error}`)
  if (readiness?.error) return unknown(`Work mode availability unavailable: ${readiness.error}`)
  if (catalog?.loading || readiness?.loading) {
    return {
      state: 'loading',
      tone: 'neutral',
      slug: '',
      label: 'Checking...',
      selectable: true,
      degraded: false,
      missing: [],
      warnings: [],
      detail: 'Work mode is loading.',
    }
  }
  const modes = mergeModes(catalog?.value?.modes, readiness?.value?.modes)
  const requested =
    catalog?.value?.lastMode || catalog?.value?.defaults?.mode || readiness?.value?.selectedMode || ''
  // A mode is selectable even when its runtime is degraded. Use the requested mode as
  // the single source of truth; only fall back when the requested slug is unknown.
  const slug = requested && modes[requested] ? requested : effectiveDefaultMode(requested, modes)
  if (!slug) {
    return {
      state: 'unknown',
      tone: 'neutral',
      slug: '',
      label: 'Unknown',
      selectable: true,
      degraded: false,
      missing: [],
      warnings: [],
      detail: 'No work mode metadata is available.',
    }
  }
  const meta = modes[slug] || {}
  const label = meta.label || slug
  const missing = Array.isArray(meta.missing) ? meta.missing : []
  const warnings = Array.isArray(meta.warnings) ? meta.warnings : []
  const notice = readiness?.value?.modeNotice || meta.notice || ''
  const degraded = meta.degraded === true || meta.ready === false || warnings.length > 0 || missing.length > 0
  if (degraded) {
    return {
      state: 'degraded',
      tone: 'warn',
      slug,
      label,
      selectable: true,
      degraded: true,
      missing,
      warnings,
      detail:
        [notice, missing.length > 0 ? `Warnings: ${missing.join(', ')}; dependent checks will report not_run.` : '', meta.hint || '']
          .filter(Boolean)
          .join(' ') || `${label} is selectable with warnings.`,
    }
  }
  return {
    state: 'available',
    tone: 'ok',
    slug,
    label,
    selectable: true,
    degraded: false,
    missing: [],
    warnings: [],
    detail: notice || `${label} is ready.`,
  }
}

function networkStatus(summary) {
  if (summary?.error) {
    return { state: 'error', tone: 'neutral', short: 'Unknown', detail: `Networks unavailable: ${summary.error}` }
  }
  if (summary?.loading) {
    return { state: 'loading', tone: 'neutral', short: 'Checking...', detail: 'Network status is loading.' }
  }
  const networks = summary?.value?.networks || {}
  const names = ['devnet', 'testnet', 'mainnet']
  const label = (name, profile) => {
    if (!profile) return 'unknown'
    return name === 'devnet'
      ? profile.status || profile.deploy || 'unknown'
      : profile.deploy || profile.status || 'unknown'
  }
  const detail = names
    .map((name) => `${name}: ${label(name, networks[name])}`)
    .join(' · ')
  const short = names
    .slice(0, 2)
    .map((name) => `${name} ${label(name, networks[name])}`)
    .join(' · ')
  return { state: 'ok', tone: 'neutral', short, detail }
}

function sidebarMenuRows({ readiness, catalog, summary }) {
  const selected = catalog?.value?.lastMode || catalog?.value?.defaults?.mode || ''
  const read = readinessStatus(readiness, selected)
  const mode = workModeStatus(catalog, readiness)
  const network = networkStatus(summary)
  return [
    {
      key: 'readiness',
      label: 'Rhobuilder readiness',
      suffix: read.label,
      tone: read.tone,
      title: `${read.label}. ${read.detail}`,
      target: 'rhobuilder',
    },
    {
      key: 'session',
      label: 'Session controls',
      suffix: `${mode.label}${mode.degraded ? ' · warnings' : ''}`,
      tone: mode.tone,
      title: `Work mode: ${mode.label}. ${mode.detail}`,
      target: 'rhobuilder-studio',
    },
    {
      key: 'networks',
      label: 'Networks',
      suffix: network.short,
      tone: network.tone,
      title: network.detail,
      target: 'rhobuilder',
    },
    {
      key: 'docs',
      label: 'Docs & shortcuts',
      suffix: 'New tab',
      tone: 'neutral',
      title: 'Open the rhobuilder manual and sidebar shortcuts.',
      href: DOCS_SHORTCUTS_URL,
    },
  ]
}

function sidebarFooterAria({ readiness, catalog, summary }) {
  const selected = catalog?.value?.lastMode || catalog?.value?.defaults?.mode || ''
  const read = readinessStatus(readiness, selected)
  const mode = workModeStatus(catalog, readiness)
  const network = networkStatus(summary)
  const detail = [read.detail, mode.detail, network.detail].filter(Boolean).join(' ')
  return `Readiness: ${read.label} · Mode: ${mode.label} · Networks: ${network.short}.${detail ? ` ${detail}` : ''}`
}

function sidebarDotColour(tone) {
  return { ok: OK, warn: WARN, fail: ERROR, neutral: MUTED }[tone] || MUTED
}

function sidebarDotStyle(tone) {
  const base = {
    flex: '0 0 auto',
    width: 10,
    height: 10,
    background: sidebarDotColour(tone),
  }
  if (tone === 'ok') return { ...base, borderRadius: '50%' }
  if (tone === 'warn') return { ...base, borderRadius: 2, transform: 'rotate(45deg)' }
  if (tone === 'fail') return { ...base, clipPath: 'polygon(50% 0,100% 100%,0 100%)' }
  return {
    ...base,
    borderRadius: '50%',
    background: 'transparent',
    border: `2px solid ${MUTED}`,
  }
}

function hoverBackground(enter, event) {
  if (event?.currentTarget?.style) {
    event.currentTarget.style.background = enter ? HOVER_BG : 'transparent'
  }
}

const SIDEBAR_ROW = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  width: '100%',
  boxSizing: 'border-box',
  padding: '7px 8px',
  border: 'none',
  borderRadius: 8,
  background: 'transparent',
  color: INK,
  cursor: 'pointer',
  font: '13px/1.35 system-ui, sans-serif',
  textAlign: 'left',
}

const SIDEBAR_SUFFIX = (tone) => ({
  marginLeft: 'auto',
  flex: '0 0 auto',
  color: sidebarDotColour(tone),
  font: '12px/1.3 system-ui, sans-serif',
  whiteSpace: 'nowrap',
})

function SidebarFooterAction(props) {
  const data = useSidebarData()
  const readiness = props.readiness || data.readiness
  const catalog = props.catalog || data.catalog
  const summary = props.summary || data.summary
  const selected = catalog?.value?.lastMode || catalog?.value?.defaults?.mode || ''
  const status = readinessStatus(readiness, selected)
  const mode = workModeStatus(catalog, readiness)
  const tone = status.tone === 'ok' && mode.degraded ? 'warn' : status.tone
  const label = status.label === 'Ready' && mode.degraded ? 'Ready with warnings' : status.label
  const aria = sidebarFooterAria({ readiness, catalog, summary })
  const open = () => {
    try {
      readiness?.refresh?.()
    } catch {
      // A refresh failure leaves the last status visible; navigation still proceeds.
    }
    try {
      props.ctx?.layout?.selectPanel('rhobuilder')
    } catch {
      // The panel may be absent in a partial build.
    }
  }
  const style = props.wide
    ? {
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        flex: '1 1 auto',
        minWidth: 0,
        width: '100%',
        height: 42,
        padding: '0 10px 0 8px',
        border: 'none',
        borderRadius: 12,
        background: 'transparent',
        color: INK,
        cursor: 'pointer',
        font: '12px/1.3 system-ui, sans-serif',
        textAlign: 'left',
      }
    : {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flex: '0 0 auto',
        width: 36,
        height: 36,
        padding: 0,
        border: 'none',
        borderRadius: '50%',
        background: 'transparent',
        cursor: 'pointer',
      }
  return h(
    'button',
    {
      type: 'button',
      'aria-label': aria,
      title: aria,
      onClick: open,
      onMouseEnter: (event) => hoverBackground(true, event),
      onMouseLeave: (event) => hoverBackground(false, event),
      style,
    },
    h('span', {
      'aria-hidden': 'true',
      style: sidebarDotStyle(tone),
    }),
    props.wide &&
      h(
        'span',
        {
          style: {
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          },
        },
        label,
      ),
  )
}

function SidebarPanellistActions(props) {
  const data = useSidebarData()
  const readiness = props.readiness || data.readiness
  const catalog = props.catalog || data.catalog
  const summary = props.summary || data.summary
  const rows = sidebarMenuRows({ readiness, catalog, summary })
  const open = (target) => {
    try {
      props.onDismiss?.()
    } catch {
      // A missing dismissal callback is harmless in a partial shell.
    }
    if (typeof props.onOpen === 'function') {
      try {
        props.onOpen(target)
        return
      } catch {
        // Fall through to the layout service.
      }
    }
    try {
      props.ctx?.layout?.selectPanel(target)
    } catch {
      // The panel may be absent in a partial build.
    }
  }
  return rows.map((row) => {
    const content = [
      h('span', { key: 'label', style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } }, row.label),
      h('span', { key: 'suffix', style: SIDEBAR_SUFFIX(row.tone) }, row.suffix),
    ]
    if (row.href) {
      return h(
        'a',
        {
          key: row.key,
          role: 'menuitem',
          href: row.href,
          target: '_blank',
          rel: 'noopener noreferrer',
          title: row.title,
          style: { ...SIDEBAR_ROW, textDecoration: 'none' },
          onClick: () => props.onDismiss?.(),
          onMouseEnter: (event) => hoverBackground(true, event),
          onMouseLeave: (event) => hoverBackground(false, event),
        },
        content,
      )
    }
    return h(
      'button',
      {
        key: row.key,
        type: 'button',
        role: 'menuitem',
        title: row.title,
        style: SIDEBAR_ROW,
        onClick: () => open(row.target),
        onMouseEnter: (event) => hoverBackground(true, event),
        onMouseLeave: (event) => hoverBackground(false, event),
      },
      content,
    )
  })
}

function SidebarSessionAction(props) {
  const data = useSidebarData()
  const readiness = props.readiness || data.readiness
  const catalog = props.catalog || data.catalog
  const mode = workModeStatus(catalog, readiness)
  if (!props.wide) return props.children
  const label =
    mode.state === 'loading'
      ? 'Work mode · checking...'
      : mode.state === 'error' || mode.state === 'unknown'
        ? 'Work mode · unknown'
        : mode.degraded
          ? `${mode.label} · warnings`
          : `Work mode: ${mode.label}`
  const chip = h(
    'button',
    {
      type: 'button',
      'aria-label': `Work mode: ${mode.label}. Open session controls.`,
      title: `Work mode: ${mode.label}. ${mode.detail}`,
      onClick: () => {
        try {
          props.ctx?.layout?.selectPanel('rhobuilder-studio')
        } catch {
          // The panel may be absent in a partial build.
        }
      },
      style: {
        alignSelf: 'flex-start',
        maxWidth: '100%',
        padding: '2px 8px',
        border: `1px solid ${BORDER}`,
        borderRadius: 999,
        background: SOFT,
        color: mode.tone === 'warn' ? WARN : MUTED,
        cursor: 'pointer',
        font: '11px/1.4 system-ui, sans-serif',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      },
    },
    label,
  )
  return h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', gap: 4, width: '100%', minWidth: 0 } },
    chip,
    props.children,
  )
}

function ModePanel({
  modes,
  mode,
  onChange,
  onRecheck,
  onStart,
  onRebranch,
  onSetupDevnet,
  devnetBusy = false,
  activeSession = false,
  busy = false,
}) {
  const entries = Object.entries(modes || {}).sort(
    (left, right) => Number(left[1]?.order ?? 0) - Number(right[1]?.order ?? 0),
  )
  const meta = modes?.[mode] || {}
  const missing = Array.isArray(meta.missing) ? meta.missing : []
  const warnings = Array.isArray(meta.warnings) ? meta.warnings : []
  const degraded = meta.degraded === true || meta.ready === false || missing.length > 0
  const hint = String(meta.hint || '')
  const action = (label, onClick, tone = 'plain') =>
    h(
      'button',
      {
        type: 'button',
        disabled: busy || typeof onClick !== 'function',
        style: {
          ...BUTTON,
          marginTop: 0,
          opacity: busy || typeof onClick !== 'function' ? 0.5 : 1,
          ...(tone === 'primary'
            ? { background: BRAND, color: '#ffffff', borderColor: BRAND }
            : {}),
        },
        onClick,
      },
      label,
    )
  return h(
    Card,
    {
      title: 'Choose how you work',
      subtitle:
        'Every mode is selectable. Missing runtime tools only make dependent checks report not_run; they never block a session.',
    },
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 4 } },
      entries.map(([key, value]) => {
        const selected = key === mode
        const valueMissing = Array.isArray(value.missing) ? value.missing : []
        const valueDegraded =
          value.degraded === true || value.ready === false || valueMissing.length > 0
        return h(
          'button',
          {
            key,
            type: 'button',
            'aria-pressed': selected,
            onClick: () => onChange?.(key),
            style: {
              textAlign: 'left',
              padding: '12px 14px',
              borderRadius: 10,
              border: `1px solid ${selected ? BRAND : BORDER}`,
              background: selected ? 'rgba(15,118,110,0.08)' : SOFT,
              color: INK,
              cursor: 'pointer',
              font: '13px/1.4 system-ui, sans-serif',
            },
          },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 } },
            h('strong', null, value.label || key),
            selected && h(Badge, { tone: 'ok' }, 'Selected'),
          ),
          value.summary && h('p', { style: { ...MUTED_TEXT, margin: '6px 0 0', fontSize: 12 } }, value.summary),
          h(
            'p',
            { style: { margin: '8px 0 0', fontSize: 12, color: valueDegraded ? WARN : OK } },
            valueDegraded
              ? `Warnings: ${valueMissing.join(', ') || 'runtime'}; dependent checks report not_run.`
              : 'Ready',
          ),
        )
      }),
    ),
    meta.summary && h('p', { style: { ...MUTED_TEXT, margin: '12px 0 0' } }, meta.summary),
    degraded &&
      h(
        'div',
        {
          role: 'status',
          style: {
            marginTop: 10,
            padding: '10px 12px',
            border: `1px solid ${WARN}`,
            borderRadius: 8,
            color: WARN,
            fontSize: 13,
          },
        },
        h('strong', null, `${meta.label || mode} is selectable with warnings. `),
        missing.includes('devnet')
          ? 'The local devnet is not running; devnet checks will report not_run. End-to-end can bring it up during the session. '
          : `Warnings: ${missing.join(', ') || 'unknown prerequisites'}. `,
        warnings.length > 0 &&
          h(
            'ul',
            { style: { margin: '6px 0 0', paddingLeft: 18 } },
            warnings.map((warning) =>
              h(
                'li',
                { key: warning.name, style: { margin: '2px 0' } },
                `${warning.name}: ${warning.detail || warning.status || 'unavailable'}`,
              ),
            ),
          ),
        hint &&
          h(
            'div',
            { style: { marginTop: 6 } },
            h('p', { style: { margin: '0 0 4px' } }, 'Fix:'),
            h(
              'div',
              { style: { display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' } },
              h('code', { style: { ...CODE, margin: 0, flex: '1 1 240px' } }, hint),
              h(CopyButton, { text: hint, label: 'Copy command' }),
            ),
          ),
        missing.includes('devnet') &&
          typeof onSetupDevnet === 'function' &&
          h(
            'div',
            { style: { marginTop: 8 } },
            h(
              'p',
              { style: { margin: '0 0 4px' } },
              'This may recreate stopped devnet containers; volumes are preserved and nothing is signed or deployed.',
            ),
            h(
              'button',
              { type: 'button', style: BUTTON, disabled: devnetBusy, onClick: onSetupDevnet },
              devnetBusy ? 'Setting up devnet…' : 'Set up devnet',
            ),
          ),
      ),
    h(
      'div',
      { style: { display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' } },
      activeSession
        ? [
            action('Rebranch', onRebranch, 'primary'),
            action('Start new session', onStart),
          ]
        : action('Start session', onStart, 'primary'),
      h('button', { type: 'button', style: BUTTON, disabled: busy, onClick: onRecheck }, 'Re-check'),
      h(
        'a',
        {
          href: '/docs/modes.html',
          target: '_blank',
          rel: 'noopener noreferrer',
          style: { ...BUTTON, textDecoration: 'none', display: 'inline-block' },
        },
        'Mode guide',
      ),
    ),
    activeSession &&
      h(
        'p',
        { style: { ...MUTED_TEXT, margin: '8px 0 0', fontSize: 12 } },
        'A mode change after the first turn uses Rebranch so the new session keeps the work.',
      ),
  )
}

function Dashboard({ ctx }) {
  const sidebar = useSidebarData()
  const summary = sidebar.summary
  const readiness = sidebar.readiness
  const catalog = sidebar.catalog
  const registry = useApi('/rhobuilder/api/registry', { primitives: [], vertices: [], edges: [] })
  const examples = useApi('/rhobuilder/api/examples', { examples: [] })
  const primitives = Array.isArray(registry.value?.primitives) ? registry.value.primitives : []
  const networks = summary.value?.networks ?? {}
  const selectedMode =
    catalog.value?.lastMode || catalog.value?.defaults?.mode || readiness.value?.selectedMode || ''
  const openPanel = (id) => {
    try {
      ctx?.layout?.selectPanel(id)
    } catch {
      // The panel is registered in the same apply; a missing key is a no-op here.
    }
  }
  return h(
    'div',
    { style: { maxWidth: 900, margin: '0 auto', padding: '22px 18px', font: '14px/1.5 system-ui, sans-serif' } },
    h(
      'div',
      { style: { display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', marginBottom: 16, flexWrap: 'wrap' } },
      h(Wordmark, { size: 34 }),
      h(
        'div',
        { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
        h(Badge, { tone: 'ok' }, 'Workspace · keys stay local'),
        h(
          'button',
          { type: 'button', style: BUTTON, onClick: () => openPanel('rhobuilder-studio') },
          'Session controls',
        ),
        h(
          'button',
          { type: 'button', style: BUTTON, onClick: () => openProviderSetup() },
          'Provider setup',
        ),
        h(DocsButton),
      ),
    ),
    h(
      'p',
      { style: { ...MUTED_TEXT, margin: '0 0 16px' } },
      'rhobuilder · choose Vibe for a labelled demo, Rholo SysDev for formal verification, or End-to-end for the full flow. Open Studio for mode, model, permission, agent family and skill controls.',
    ),
    h(Readiness, { readiness, selectedMode }),
    h(
      'div',
      { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 } },
      h(NetworkCard, { name: 'devnet', profile: networks.devnet }),
      h(NetworkCard, { name: 'testnet', profile: networks.testnet }),
      h(NetworkCard, { name: 'mainnet', profile: networks.mainnet }),
    ),
    h(
      Card,
      {
        title: 'Primitive graph',
        subtitle: registry.error
          ? 'Registry unavailable.'
          : `${primitives.length} registered primitive(s), ${(registry.value?.edges ?? []).length} cross-app edge(s).`,
      },
      registry.error && h('p', { style: { color: ERROR } }, `Registry: ${registry.error}`),
      h(Domains, { primitives }),
      h(
        'p',
        { style: { ...MUTED_TEXT, marginTop: 10 } },
        'The registry is curated, not auto-discovered. A rho:id lookup proves resolution, not code identity.',
      ),
    ),
    h(DesignComposer),
    h(Examples, { examples }),
    h(ProjectStatus),
    h(Evidence),
    h(Preflight),
    h(
      Card,
      { title: 'Truthful status' },
      h(Badge, { tone: 'ok' }, 'P5 devnet measured'),
      h('span', { style: { margin: '0 6px' } }),
      h(Badge, { tone: 'warn' }, 'P6 testnet code-complete, live gated'),
      h('span', { style: { margin: '0 6px' } }),
      h(Badge, { tone: 'neutral' }, 'generic scaffolds: model owed'),
      h(
        'p',
        { style: { ...MUTED_TEXT, margin: '8px 0 0' } },
        'The testnet baseline is blocked on r-cash component:account-factory being verified. Scaffold does not mean finished; proved-model is a shallow Lean model, never a Rholang refinement.',
      ),
    ),
    h(CliHandoff),
    h(
      'p',
      { style: { ...MUTED_TEXT, marginTop: 16 } },
      'Built on DeepSeek Harness (MIT). rhobuilder is AGPL-3.0-only. Signing and the live gate stay in the CLI; the studio never holds a plaintext key.',
    ),
  )
}

function useSyncStore(store) {
  return React.useSyncExternalStore(
    (notify) => (store ? store.subscribe(notify) : () => {}),
    () => (store ? store.getSnapshot() : { ids: [], byId: {} }),
  )
}

function modelChoices(catalog) {
  const out = []
  for (const group of catalog?.groups ?? []) {
    for (const model of group.models ?? []) {
      out.push({
        key: `${group.id}::${model.id}`,
        provider: group.id,
        model: model.id,
        label: `${group.name || group.id} · ${model.name || model.id}`,
      })
    }
  }
  return out
}

function splitModelKey(value) {
  const [provider, model] = String(value ?? '').split('::')
  return { provider: provider || '', model: model || '' }
}

function studioToken() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(12)
      crypto.getRandomValues(bytes)
      return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
    }
  } catch {
    // Fall back to the historical generator only when Web Crypto is unavailable.
  }
  return `${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`
}

function pruneSessionTokens(ids, map) {
  const keep = new Set(Array.isArray(ids) ? ids.map(String) : [])
  let removed = 0
  for (const key of [...map.keys()]) {
    if (!keep.has(String(key))) {
      map.delete(key)
      removed += 1
    }
  }
  return removed
}

async function postStudio(path, body) {
  const response = await studioFetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const value = await response.json().catch(() => ({}))
  if (!response.ok || value?.ok === false) {
    const error = new Error(value?.error || `HTTP ${response.status}`)
    error.value = value
    throw error
  }
  return value
}

function StudioPanel({ ctx, sessionId }) {
  const catalog = useApi('/rhobuilder/api/studio/catalog', {
    providers: [],
    skills: [],
    skillProfiles: {},
    families: {},
    defaults: {},
    capabilities: {},
    workspace: '',
  })
  const readiness = useApi('/rhobuilder/api/readiness', { checks: [], modes: {} })
  const sessions = useSyncStore(ctx?.sessions?.list)
  const ids = Array.isArray(sessions?.ids) ? sessions.ids : []
  React.useEffect(() => {
    // An empty list is the initial loading state, not a reason to drop every token.
    if (ids.length > 0) pruneSessionTokens(ids, STUDIO_SESSION_TOKENS)
  }, [ids.join('\x00')])
  const [active, setActive] = React.useState(sessionId || '')
  const [workspacePath, setWorkspacePath] = React.useState('')
  const [models, setModels] = React.useState({ groups: [], default: null })
  const [modelKey, setModelKey] = React.useState('')
  const [effort, setEffort] = React.useState('')
  const [permission, setPermission] = React.useState('workspace-write')
  const [family, setFamily] = React.useState(catalog.value?.defaults?.family || 'team')
  const [profile, setProfile] = React.useState(catalog.value?.defaults?.skillProfile || 'core')
  const [mode, setMode] = React.useState('')
  const [modeTouched, setModeTouched] = React.useState(false)
  const [familyTouched, setFamilyTouched] = React.useState(false)
  const [profileTouched, setProfileTouched] = React.useState(false)
  const [skillsTouched, setSkillsTouched] = React.useState(false)
  const [skills, setSkills] = React.useState([])
  const [token, setToken] = React.useState('')
  const [notice, setNotice] = React.useState('')
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [devnetBusy, setDevnetBusy] = React.useState(false)
  const [brief, setBrief] = React.useState('')
  const [rebranch, setRebranch] = React.useState(false)
  const setupVersion = useProviderSetupVersion()
  const [configuredRefs, setConfiguredRefs] = React.useState([])
  const [catalogError, setCatalogError] = React.useState('')
  const [keyStatusError, setKeyStatusError] = React.useState('')

  React.useEffect(() => {
    if (sessionId) setActive(sessionId)
  }, [sessionId])
  React.useEffect(() => {
    if (!active && ids.length > 0) setActive(ids[ids.length - 1])
  }, [active, ids.length])
  React.useEffect(() => {
    setToken(STUDIO_SESSION_TOKENS.get(active) || '')
  }, [active])
  React.useEffect(() => {
    let live = true
    if (!ctx?.remote?.session?.modelCatalog) return undefined
    ctx.remote.session
      .modelCatalog()
      .then((result) => {
        if (!live) return
        if (result.ok) {
          setModels(result.value)
          setCatalogError('')
        } else {
          setCatalogError(
            result.error?.message || 'The model catalog could not load.',
          )
        }
      })
      .catch((failure) => {
        if (live) {
          setCatalogError(failure?.message || 'The model catalog could not load.')
        }
      })
    return () => {
      live = false
    }
  }, [setupVersion])
  React.useEffect(() => {
    const providers = Array.isArray(catalog.value?.providers) ? catalog.value.providers : []
    const refs = providerRefs(providers)
    if (!refs.length || !ctx?.remote?.credentials?.describe) return undefined
    let live = true
    void (async () => {
      await browserCredentialsHydration
      if (!live) return
      try {
        const result = await ctx.remote.credentials.describe(refs)
        if (!live) return
        if (!result.ok) {
          setKeyStatusError(
            result.error?.message || 'Stored-key status is unavailable.',
          )
          return
        }
        setConfiguredRefs(
          refs.filter((ref) => result.value?.[ref]?.configured === true),
        )
        setKeyStatusError('')
      } catch (failure) {
        if (live) {
          setKeyStatusError(
            failure?.message || 'Stored-key status is unavailable.',
          )
        }
      }
    })()
    return () => {
      live = false
    }
  }, [setupVersion, catalog.value?.providers])
  const choices = modelChoices(models)
  React.useEffect(() => {
    if (modelKey || choices.length === 0) return
    const preferred = models.default
    setModelKey(preferred ? `${preferred.provider}::${preferred.model}` : choices[0].key)
  }, [modelKey, choices.length])
  React.useEffect(() => {
    const next = catalog.value?.defaults?.family
    if (next) setFamily((current) => current || next)
  }, [catalog.value?.defaults?.family])
  React.useEffect(() => {
    const next = catalog.value?.defaults?.skillProfile
    if (next) setProfile((current) => current || next)
  }, [catalog.value?.defaults?.skillProfile])
  React.useEffect(() => {
    const names = catalog.value?.skillProfiles?.[profile]
    if (Array.isArray(names) && !skillsTouched) setSkills(names)
  }, [profile, catalog.value, skillsTouched])

  const modes = mergeModes(catalog.value?.modes, readiness.value?.modes)
  React.useEffect(() => {
    if (modeTouched) return
    const preferred = catalog.value?.lastMode || catalog.value?.defaults?.mode
    const next = effectiveDefaultMode(preferred, modes)
    if (next) setMode(next)
  }, [modeTouched, catalog.value?.lastMode, catalog.value?.defaults?.mode, readiness.value?.modes])
  React.useEffect(() => {
    if (!mode) return
    const meta = modes[mode] || {}
    if (!familyTouched && meta.family) setFamily(meta.family)
    if (!profileTouched && meta.skillProfile) setProfile(meta.skillProfile)
  }, [mode, familyTouched, profileTouched, catalog.value?.modes, readiness.value?.modes])

  const activeSession = Boolean(active)
  const familyMeta = catalog.value?.families?.[family] || {}
  const modeMeta = modes[mode] || {}
  const modeDefaultFamily = modeMeta.family || catalog.value?.defaults?.family || family
  const modeDefaultProfile = modeMeta.skillProfile || catalog.value?.defaults?.skillProfile || profile
  const diverged = familyTouched || profileTouched || skillsTouched
  const requiredSkills = new Set(
    Array.isArray(catalog.value?.skillProfiles?.[modeMeta.skillProfile])
      ? catalog.value.skillProfiles[modeMeta.skillProfile]
      : [],
  )
  const catalogSkills = Array.isArray(catalog.value?.skills) ? catalog.value.skills : []
  const applyMode = (next) => {
    setModeTouched(true)
    setMode(next)
    const meta = modes[next] || {}
    if (meta.family) {
      setFamily(meta.family)
      setFamilyTouched(false)
    }
    if (meta.skillProfile) {
      setProfile(meta.skillProfile)
      setProfileTouched(false)
      const names = catalog.value?.skillProfiles?.[meta.skillProfile]
      if (Array.isArray(names)) setSkills(names)
      setSkillsTouched(false)
    }
    if (activeSession) {
      setNotice('Mode changed. Use Rebranch to keep this work in the new mode.')
    }
  }
  const resetModeDefaults = () => {
    const meta = modes[mode] || {}
    if (meta.family) {
      setFamily(meta.family)
      setFamilyTouched(false)
    }
    if (meta.skillProfile) {
      setProfile(meta.skillProfile)
      setProfileTouched(false)
      const names = catalog.value?.skillProfiles?.[meta.skillProfile]
      if (Array.isArray(names)) setSkills(names)
      setSkillsTouched(false)
    }
  }

  const button = (label, onClick, disabled = false, tone = 'plain', title) =>
    h(
      'button',
      {
        type: 'button',
        style: {
          ...BUTTON,
          marginTop: 0,
          opacity: disabled ? 0.5 : 1,
          ...(tone === 'primary'
            ? { background: BRAND, color: '#ffffff', borderColor: BRAND }
            : {}),
        },
        disabled: disabled || busy,
        ...(title ? { title } : {}),
        onClick,
      },
      label,
    )

  const refreshModels = async () => {
    setError('')
    try {
      const result = await callWithin(
        ctx?.remote?.session,
        'modelCatalog',
        'the model catalog',
      )
      if (!result.ok) throw new Error(result.error?.message || 'model catalog failed')
      setModels(result.value)
      setNotice('Model catalog refreshed.')
    } catch (failure) {
      setError(failure?.message ?? String(failure))
    }
  }

  const applyModel = async () => {
    setError('')
    setNotice('')
    const selection = splitModelKey(modelKey)
    const blocker = modelApplyBlocker({
      active,
      provider: selection.provider,
      model: selection.model,
    })
    if (blocker) {
      setError(blocker)
      return
    }
    setBusy(true)
    try {
      const result = await ctx.remote.session.selectModel({
        sessionId: active,
        provider: selection.provider,
        model: selection.model,
        ...(effort ? { reasoningEffort: effort } : {}),
      })
      if (!result.ok) throw new Error(result.error?.message || 'model selection failed')
      setNotice('Model applies to the next turn.')
    } catch (failure) {
      setError(failure?.message ?? String(failure))
    } finally {
      setBusy(false)
    }
  }

  const applyPermission = async () => {
    setError('')
    setNotice('')
    if (!active) {
      setError('Start or select a session first.')
      return
    }
    setBusy(true)
    try {
      const binding = ctx.sessions.binding(active)
      if (!binding) throw new Error('the session is not ready yet')
      const result = await binding.session.command(`/permission ${permission}`)
      if (!result.ok) throw new Error(result.error?.message || 'permission change failed')
      setNotice(`Permission is now ${permission}.`)
    } catch (failure) {
      setError(failure?.message ?? String(failure))
    } finally {
      setBusy(false)
    }
  }

  const setupDevnet = async () => {
    setError('')
    setNotice('')
    setDevnetBusy(true)
    try {
      const value = await postStudio('/rhobuilder/api/studio/devnet', {
        action: 'up',
        confirm: true,
      })
      setNotice(
        `Devnet ${value.state || 'up'}; re-checking readiness. Volumes were preserved.`,
      )
      readiness.refresh?.()
      try {
        sidebarRefresh()
      } catch {
        // The sidebar store may be unavailable in a partial build.
      }
    } catch (failure) {
      const value = failure?.value || {}
      setError(value.hint || value.error || failure?.message || String(failure))
    } finally {
      setDevnetBusy(false)
    }
  }

  const applySkills = async () => {
    setError('')
    setNotice('')
    const currentToken = STUDIO_SESSION_TOKENS.get(active) || token
    if (!currentToken) {
      setError('Start a Studio session first; skills are scoped to the token it creates.')
      return
    }
    setBusy(true)
    try {
      const value = await postStudio('/rhobuilder/api/studio/skills', {
        token: currentToken,
        skills,
      })
      setNotice(
        `Skill set saved${value.fallback ? ' (shared family catalog)' : ''}; it applies from the next turn.`,
      )
    } catch (failure) {
      setError(failure?.message ?? String(failure))
    } finally {
      setBusy(false)
    }
  }

  const startSession = async (continuity = '') => {
    setError('')
    setNotice('')
    const blocker = sessionCreateBlocker(ctx)
    if (blocker) {
      setError(blocker)
      return
    }
    setBusy(true)
    try {
      const freshToken = studioToken()
      const preset = await postStudio('/rhobuilder/api/studio/preset', {
        token: freshToken,
        mode,
        family,
        skills,
      })
      const request = { agentPreset: preset.agentPreset }
      const target = (workspacePath || catalog.value?.workspace || '').trim()
      if (target) request.cwd = target
      const created = await ctx.remote.session.create(request)
      if (!created.ok) throw new Error(created.error?.message || 'session creation failed')
      const newId = created.value.sessionId
      await postStudio('/rhobuilder/api/studio/bind', {
        token: freshToken,
        sessionId: newId,
      })
      STUDIO_SESSION_TOKENS.set(newId, freshToken)
      setToken(freshToken)
      setActive(newId)
      // Carry the Studio model/effort and permission into the new session before the
      // first prompt; failures are notices, not session blockers.
      const selection = splitModelKey(modelKey)
      if (selection.provider && selection.model && ctx?.remote?.session?.selectModel) {
        try {
          await ctx.remote.session.selectModel({
            sessionId: newId,
            provider: selection.provider,
            model: selection.model,
            ...(effort ? { reasoningEffort: effort } : {}),
          })
        } catch {
          // The session starts with the provider default; the user can Apply model.
        }
      }
      try {
        const binding = ctx?.sessions?.binding?.(newId)
        if (binding?.session?.command) {
          await binding.session.command(`/permission ${permission}`)
        }
      } catch {
        // The permission can be applied later from the Session card.
      }
      if (preset.mode) {
        setMode(preset.mode)
        setModeTouched(true)
      }
      if (preset.family) setFamily(preset.family)
      if (Array.isArray(preset.skills)) setSkills(preset.skills)
      if (continuity) {
        const content = [{ type: 'text', text: continuity }]
        if (ctx.sessions?.using) {
          await ctx.sessions.using(
            newId,
            { source: 'rhobuilderStudio' },
            async (reference) => {
              const session = reference?.binding?.session
              if (!session) throw new Error('the continuity session is not ready')
              return session.prompt(content, 'queue')
            },
          )
        } else {
          const binding = ctx.sessions?.binding?.(newId)
          if (!binding?.session) throw new Error('the continuity session is not ready')
          await binding.session.prompt(content, 'queue')
        }
      }
      if (ctx.uiWorkspace?.openSession) ctx.uiWorkspace.openSession(newId)
      setRebranch(false)
      const warningNames = Array.isArray(preset.missing) ? preset.missing : []
      setNotice(
        `Started a ${preset.family || family} session in ${preset.mode || mode} mode${
          warningNames.length > 0
            ? ` with warnings: ${warningNames.join(', ')}; dependent checks will report not_run`
            : ''
        }${preset.fallback ? ' with the shared skill catalog' : ''}.`,
      )
    } catch (failure) {
      const value = failure?.value || {}
      const detail =
        value.modeNotice ||
        (Array.isArray(value.missing) && value.missing.length
          ? `${failure?.message || 'session start failed'}; warnings: ${value.missing.join(', ')}`
          : failure?.message ?? String(failure))
      setError(value.hint ? `${detail} ${value.hint}` : detail)
    } finally {
      setBusy(false)
    }
  }

  const openRebranch = async () => {
    setError('')
    setNotice('')
    setRebranch(true)
    setBrief(
      `Continue the rhobuilder work from session ${active || '(none)'}.\n\nMode: ${mode || '(choose a mode)'}\nObjective: \nDecisions: \nOpen work: \nFiles: design.json and the current project.`,
    )
    if (!active || !ctx?.remote?.session?.events) return
    try {
      const page = await ctx.remote.session.events({
        address: { kind: 'session', sessionId: active },
        maxMessages: 40,
      })
      if (!page.ok) return
      const text = (page.value.records ?? [])
        .map((record) => record?.data?.text ?? record?.text ?? '')
        .filter((item) => typeof item === 'string' && item.trim())
        .join('\n')
        .slice(-12000)
      if (text) setBrief(text)
    } catch {
      // Keep the default brief; the user can edit it.
    }
  }

  const select = (value, onChange, options, ariaLabel = '') =>
    h(
      'select',
      {
        style: FIELD,
        ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
        value,
        onChange: (event) => onChange(event.target.value),
      },
      options.map(([key, label]) => h('option', { key, value: key }, label)),
    )

  const openPanel = (id) => {
    try {
      ctx?.layout?.selectPanel(id)
    } catch {
      // A missing main key is a no-op; both panels are registered in this apply.
    }
  }
  const providers = Array.isArray(catalog.value?.providers) ? catalog.value.providers : []

  return h(
    'div',
    {
      style: {
        maxWidth: 980,
        margin: '0 auto',
        padding: '22px 18px',
        font: '14px/1.5 system-ui, sans-serif',
      },
    },
    h(
      'div',
      {
        style: {
          display: 'flex',
          justifyContent: 'space-between',
          gap: 12,
          alignItems: 'center',
          marginBottom: 16,
        },
      },
      h(Wordmark, { size: 34 }),
      h(
        'div',
        { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
        h(Badge, { tone: 'ok' }, 'Session controls · no key held'),
        h(DocsButton),
        h(
          'button',
          { type: 'button', style: BUTTON, onClick: () => openPanel('rhobuilder') },
          'Open dashboard',
        ),
      ),
    ),
    h(
      'p',
      { style: { ...MUTED_TEXT, margin: '0 0 16px' } },
      'Pick the mode, model, permission, agent family and skills for this session. Model and permission change in place; skills apply from the next turn; a mode or family change after the first turn starts a continuity session.',
    ),
    h(ModePanel, {
      modes,
      mode,
      onChange: applyMode,
      onRecheck: () => {
        readiness.refresh?.()
        try {
          sidebarRefresh(true)
        } catch {
          // The Studio panel can still refresh its own copy.
        }
      },
      onStart: () => startSession(),
      onRebranch: openRebranch,
      onSetupDevnet: setupDevnet,
      devnetBusy,
      activeSession,
      busy,
    }),
    h(
      Card,
      {
        title: 'Session',
        subtitle: activeSession ? `Active session ${active}` : 'No active session yet',
        aside:
          ids.length > 1
            ? select(active, setActive, ids.map((id) => [id, id.slice(0, 12)]), 'Active session')
            : null,
      },
      h('div', { style: GRID },
        h('label', { style: LABEL }, 'Model', select(modelKey, setModelKey, choices.map((item) => [item.key, item.label]))),
        h('label', { style: LABEL }, 'Reasoning', select(effort, setEffort, [['', 'default'], ['off', 'off'], ['low', 'low'], ['high', 'high'], ['max', 'max']])),
        h('label', { style: LABEL }, 'Permission', select(permission, setPermission, [['workspace-write', 'workspace-write'], ['read-only', 'read-only']])),
        h('label', { style: LABEL }, 'Workspace path', h('input', {
          style: FIELD,
          value: workspacePath,
          placeholder: catalog.value?.workspace || 'the pinned checkout',
          onChange: (event) => setWorkspacePath(event.target.value),
        })),
      ),
      h('div', { style: { display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' } },
        button(
          'Apply model',
          applyModel,
          !activeSession || choices.length === 0,
          'plain',
          !activeSession
            ? 'Start or select a session first.'
            : choices.length === 0
              ? 'Connect a provider or refresh the model catalog first.'
              : undefined,
        ),
        button(
          'Apply permission',
          applyPermission,
          !activeSession,
          'plain',
          !activeSession ? 'Start or select a session first.' : undefined,
        ),
        button('Refresh models', refreshModels),
      ),
      catalogError &&
        h(
          'p',
          { style: { color: ERROR, fontSize: 12, margin: '8px 0 0' } },
          `Model catalog: ${catalogError} Use Refresh models to retry.`,
        ),
    ),
    h(
      'details',
      { style: { margin: '0 0 14px' } },
      h(
        'summary',
        { style: { cursor: 'pointer', padding: '8px 2px', fontSize: 13, fontWeight: 600, color: INK } },
        'Advanced — agent family and skill pack',
      ),
      h(
        Card,
        {
          title: 'Agent family',
          subtitle: `${familyMeta.label || family} · root ${familyMeta.root || '?'} · depth ${familyMeta.maxDepth ?? 0} · tasks ${familyMeta.maxTasks ?? 0}`,
        },
        h('div', { style: GRID },
          h(
            'label',
            { style: LABEL },
            'Family',
            select(
              family,
              (next) => {
                setFamily(next)
                setFamilyTouched(true)
              },
              Object.entries(catalog.value?.families || {}).map(([key, meta]) => [key, meta.label || key]),
            ),
          ),
        ),
        h(
          'p',
          { style: { ...MUTED_TEXT, margin: '10px 0 0' } },
          'The family sets the planner → leads → specialists roster. The selected mode supplies a default; changing it is an explicit customisation.',
        ),
      ),
      h(
        Card,
        {
          title: 'Skill pack',
          subtitle: `${skills.length} of ${catalogSkills.length} catalog skill(s), plus the build and mode procedures`,
        },
        h('div', { style: GRID },
          h(
            'label',
            { style: LABEL },
            'Skill pack',
            select(
              profile,
              (next) => {
                setProfile(next)
                setProfileTouched(true)
              },
              Object.keys(catalog.value?.skillProfiles || {}).map((key) => [key, key]),
            ),
          ),
        ),
        h(
          'div',
          { style: { maxHeight: 180, overflow: 'auto', border: `1px solid ${BORDER}`, borderRadius: 8, padding: '6px 10px', marginTop: 10 } },
          catalogSkills.map((skill) => {
            const locked = requiredSkills.has(skill.name)
            return h(
              'label',
              { key: skill.name, style: { display: 'flex', gap: 8, alignItems: 'center', padding: '3px 0', fontSize: 12 } },
              h('input', {
                type: 'checkbox',
                checked: skills.includes(skill.name),
                disabled: locked,
                title: locked ? 'Required by the selected mode' : undefined,
                onChange: () => {
                  setSkillsTouched(true)
                  setSkills((current) =>
                    current.includes(skill.name)
                      ? current.filter((name) => name !== skill.name)
                      : [...current, skill.name],
                  )
                },
              }),
              h('span', null, skill.name),
              locked && h('span', { style: { ...MUTED_TEXT, fontSize: 11 } }, 'mode-required'),
            )
          }),
        ),
        h(
          'p',
          { style: { ...MUTED_TEXT, margin: '10px 0 0' } },
          'The build procedure and the selected mode instruction are always included. A toggle applies from the next turn; it never rewrites the current turn.',
        ),
        h('div', { style: { display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' } },
          button('Apply skills', applySkills, !activeSession),
        ),
      ),
      diverged &&
        h(
          'div',
          {
            style: {
              margin: '0 0 10px',
              padding: '9px 12px',
              border: `1px solid ${BORDER}`,
              borderRadius: 8,
              fontSize: 12,
              color: MUTED,
            },
          },
          `Using ${family} family and ${profile} skill pack; mode defaults are ${modeDefaultFamily} and ${modeDefaultProfile}. `,
          button('Reset to mode defaults', resetModeDefaults),
        ),
    ),
    h(
      Card,
      {
        title: 'Providers',
        subtitle: catalog.value?.browserCredentials === true
          ? 'Endpoints are preloaded; your key stays in this browser.'
          : catalog.value?.hosted
            ? 'Endpoints are preloaded; your key stays in this instance\'s DSH home on the server.'
            : 'Endpoints are preloaded; keys stay in the DSH credential store.',
      },
      providers.length === 0
        ? h('p', { style: { margin: '8px 0 0', fontSize: 13 } }, 'No providers declared.')
        : h(
            'div',
            { style: { display: 'grid', gap: 9, marginTop: 8 } },
            providers.map((provider) =>
              h(
                'div',
                {
                  key: provider.slug,
                  style: {
                    display: 'grid',
                    gridTemplateColumns: '1fr auto',
                    gap: 8,
                    alignItems: 'center',
                  },
                },
                h(
                  'div',
                  null,
                  h('strong', { style: { fontSize: 13 } }, provider.label),
                  h(
                    'div',
                    { style: { ...MUTED_TEXT, fontSize: 12 } },
                    provider.defaultModel || provider.baseURL || provider.provider,
                  ),
                ),
                h(
                  'div',
                  { style: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' } },
                  h(
                    Badge,
                    {
                      tone: credentialBadge(
                        configuredRefs.includes(provider.ref),
                        keyStatusError,
                      ).tone,
                    },
                    credentialBadge(
                      configuredRefs.includes(provider.ref),
                      keyStatusError,
                    ).label,
                  ),
                  safeLink(provider.billingURL) &&
                    h(
                      'a',
                      {
                        href: safeLink(provider.billingURL),
                        target: '_blank',
                        rel: 'noopener noreferrer',
                        style: { fontSize: 12, color: LINK },
                      },
                      'Billing / usage',
                    ),
                ),
              ),
            ),
          ),
      h(
        'div',
        { style: { display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' } },
        button('Connect or replace key', () => openProviderSetup(), false, 'primary'),
        button('Refresh models', refreshModels),
      ),
      keyStatusError &&
        h(
          'p',
          { style: { color: WARN, fontSize: 12, margin: '8px 0 0' } },
          `Stored-key status is unavailable: ${keyStatusError}`,
        ),
      h(
        'p',
        { style: { ...MUTED_TEXT, margin: '10px 0 0' } },
        hostedKeyCopy(catalog.value?.hosted, catalog.value?.browserCredentials === true),
      ),
      catalog.value?.credentialStore &&
        h(
          'p',
          { style: { ...MUTED_TEXT, margin: '6px 0 0', fontSize: 12 } },
          `${catalog.value?.browserCredentials === true ? 'Browser' : catalog.value?.hosted ? 'This instance' : 'Launcher'} credential store: ${catalog.value.credentialStore}`,
        ),
      catalog.value?.publicAccount &&
        h(
          'p',
          { style: { ...MUTED_TEXT, margin: '6px 0 0', fontSize: 12 } },
          `Signed in as ${catalog.value.publicAccount}.`,
        ),
      h(
        'p',
        { style: { ...MUTED_TEXT, margin: '6px 0 0', fontSize: 12 } },
        'Quota exhausted? That is the provider account limit, not a rhobuilder limit. Use Billing / usage, or replace the key here.',
      ),
    ),
    h(WalletCard, { ctx }),
    (notice || error) &&
      h(
        'p',
        {
          style: {
            margin: '0 0 14px',
            padding: '9px 12px',
            borderRadius: 8,
            border: `1px solid ${BORDER}`,
            color: error ? ERROR : OK,
            background: error ? 'rgba(180,35,24,0.08)' : 'rgba(15,118,110,0.08)',
            fontSize: 13,
          },
        },
        error || notice,
      ),
    rebranch &&
      h(
        Card,
        {
          title: 'Rebranch',
          subtitle: 'Edit the continuity brief, then start the new session. The old session remains.',
          aside: button('Cancel', () => setRebranch(false)),
        },
        h('textarea', {
          style: { ...FIELD, minHeight: 180, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12 },
          value: brief,
          onChange: (event) => setBrief(event.target.value),
        }),
        h('div', { style: { display: 'flex', gap: 8, marginTop: 12 } },
          button('Create continuity session', () => startSession(brief), false, 'primary'),
        ),
      ),
    h(
      'p',
      { style: { ...MUTED_TEXT, marginTop: 16 } },
      'The planner hierarchy and the full skill catalog are always mounted; nothing here needs a launcher flag.',
    ),
  )
}

function About({ ctx }) {
  const catalog = useApi('/rhobuilder/api/studio/catalog', {
    providers: [],
    credentialStore: '',
  })
  const notice = useStudioNotice()
  const session = sessionCardCopy(catalog.value)
  const setupVersion = useProviderSetupVersion()
  const [configuredRefs, setConfiguredRefs] = React.useState([])
  const [describeError, setDescribeError] = React.useState('')
  const [signOutError, setSignOutError] = React.useState('')
  const providers = Array.isArray(catalog.value?.providers) ? catalog.value.providers : []
  React.useEffect(() => {
    const refs = providerRefs(providers)
    if (!refs.length || !ctx?.remote?.credentials?.describe) return undefined
    let live = true
    void (async () => {
      await browserCredentialsHydration
      if (!live) return
      try {
        const result = await ctx.remote.credentials.describe(refs)
        if (!live) return
        if (!result.ok) {
          setDescribeError(
            result.error?.message || 'Stored-key status is unavailable.',
          )
          return
        }
        setConfiguredRefs(refs.filter((ref) => result.value?.[ref]?.configured === true))
        setDescribeError('')
      } catch (failure) {
        if (live) {
          setDescribeError(
            failure?.message || 'Stored-key status is unavailable.',
          )
        }
      }
    })()
    return () => {
      live = false
    }
  }, [setupVersion, catalog.value?.providers])
  const stored = providers.filter((provider) => configuredRefs.includes(provider.ref))
  const browserMode = catalog.value?.browserCredentials === true
  return h(
    Card,
    { title: 'rhobuilder settings' },
    h('p', { style: { margin: 0 } }, 'A DSH app builder for rhovision dApps on rholo.'),
    h('h3', { style: { margin: '14px 0 4px', fontSize: 14 } }, 'Provider & key'),
    h(
      'p',
      { style: { margin: 0, fontSize: 13 } },
      describeError
        ? `Key status unavailable: ${describeError}`
        : stored.length
          ? `Key stored: ${stored.map((provider) => provider.label).join(' · ')}`
          : browserMode
            ? 'No provider key detected in this browser.'
            : catalog.value?.hosted
              ? 'No provider key detected in this instance\'s DSH home.'
              : 'No provider key detected in the launcher credential store.',
    ),
    catalog.value?.hosted &&
      !browserMode &&
      h(
        'p',
        { style: { ...MUTED_TEXT, margin: '4px 0 0', fontSize: 12 } },
        'This instance has its own DSH home. Its key is not shared with other users on this server.',
      ),
    catalog.value?.credentialStore &&
      h(
        'p',
        { style: { ...MUTED_TEXT, margin: '4px 0 0', fontSize: 12 } },
        `${browserMode ? 'Browser' : catalog.value?.hosted ? 'This instance' : 'Launcher'} credential store: ${catalog.value.credentialStore}`,
      ),
    h(
      'button',
      {
        type: 'button',
        style: { ...BUTTON, background: BRAND, color: '#ffffff', borderColor: BRAND },
        onClick: () => openProviderSetup(),
      },
      'Connect or replace key',
    ),
    browserMode &&
      stored.length > 0 &&
      h(
        'button',
        {
          type: 'button',
          style: { ...BUTTON, marginTop: 8 },
          onClick: async () => {
            for (const provider of stored) {
              removeBrowserCredential(provider.ref)
              try {
                await ctx.remote.credentials.unset?.(provider.ref)
              } catch {
                // The browser copy is gone; the host memory clears on restart.
              }
            }
            setConfiguredRefs([])
          },
        },
        'Forget browser-stored key',
      ),
    h('h3', { style: { margin: '16px 0 4px', fontSize: 14 } }, 'Studio session'),
    h('p', { style: { margin: 0, fontSize: 13 } }, session.title),
    h('p', { style: { ...MUTED_TEXT, margin: '4px 0 0', fontSize: 12 } }, session.body),
    notice.phase !== 'idle' &&
      h(
        'p',
        { style: { ...MUTED_TEXT, margin: '6px 0 0', fontSize: 12 } },
        `Connection: ${noticeCopy(notice.phase, notice.config || {}, notice.detail)?.title ?? 'reconnecting'}`,
      ),
    h(
      'form',
      {
        method: 'post',
        action: '/rhobuilder/api/session/sign-out',
        style: { margin: '10px 0 0' },
        onSubmit: async (event) => {
          event.preventDefault()
          if (
            typeof globalThis.confirm === 'function' &&
            !globalThis.confirm('Sign out of this browser? Your chats and designs stay saved.')
          ) {
            return
          }
          setSignOutError('')
          const result = await requestSignOut()
          if (!result.ok) {
            setSignOutError(result.error)
            return
          }
          noteUserSignOut(result.config || catalog.value)
          try {
            connectionOf(ctx)?.reconnect?.()
          } catch {
            // The modal is the authoritative signed-out state.
          }
        },
      },
      h(
        'button',
        { type: 'submit', style: BUTTON },
        'Sign out of this browser',
      ),
    ),
    signOutError &&
      h(
        'p',
        { role: 'alert', style: { margin: '6px 0 0', fontSize: 12, color: ERROR } },
        signOutError,
      ),
    h(
      'p',
      { style: { ...MUTED_TEXT, margin: '6px 0 0', fontSize: 12 } },
      'Signing out clears this browser only. Chats and designs stay saved. Restarting the studio changes its sign-in link but does not sign out browsers that already hold a cookie.',
    ),
    h(
      'p',
      { style: { ...MUTED_TEXT, margin: '12px 0 0', fontSize: 12 } },
      'The sidebar More menu, account Feedback link, credits/top-up, and Settings → General → Open configuration file belong to DeepSeek Harness. Open configuration file edits the DSH settings document (model/provider configuration); it is not the rhobuilder key store. Keys are managed in Studio → Providers.',
    ),
    h(
      'p',
      { style: { ...MUTED_TEXT, margin: '8px 0 0' } },
      h(DocsButton),
      ' The same manual is served at /docs.',
    ),
    h(
      'p',
      { style: { ...MUTED_TEXT, margin: '8px 0 0' } },
      'Source: ',
      h(
        'a',
        {
          href: 'https://github.com/rhovision-org/rhobuilder',
          target: '_blank',
          rel: 'noopener noreferrer',
          style: { color: LINK },
        },
        'github.com/rhovision-org/rhobuilder',
      ),
      ' · ',
      h(
        'a',
        {
          href: 'https://github.com/rhovision-org/rhobuilder/issues',
          target: '_blank',
          rel: 'noopener noreferrer',
          style: { color: LINK },
        },
        'Report a rhobuilder issue',
      ),
      ' · Originated by Patrick Mockridge.',
    ),
    h(
      'p',
      { style: MUTED_TEXT },
      'Version 0.1.0 · the UI never holds a plaintext key; signing and the live gate stay in the CLI.',
    ),
  )
}

function quotaSelector(owner) {
  return owner && owner.code === 'QUOTA' ? owner : null
}

function QuotaNotice({ matched }) {
  const [providers, setProviders] = React.useState(STUDIO_PROVIDERS)
  const [catalogError, setCatalogError] = React.useState(false)
  React.useEffect(() => {
    let live = true
    loadProviderCatalog()
      .then((list) => live && setProviders(list))
      .catch(() => {
        if (live) setCatalogError(true)
      })
    return () => {
      live = false
    }
  }, [])
  if (!matched) return null
  const links = billingLinks(providers)
  return h(
    'div',
    {
      role: 'alert',
      'aria-live': 'assertive',
      style: {
        ...CARD,
        position: 'fixed',
        right: 16,
        bottom: 16,
        zIndex: 1200,
        width: 'min(460px, calc(100vw - 32px))',
        borderColor: WARN,
        boxShadow: '0 12px 32px rgba(11, 18, 32, 0.18)',
      },
    },
    h(
      'strong',
      { style: { display: 'block', fontSize: 14, color: WARN } },
      'Model provider quota exhausted',
    ),
    h(
      'p',
      { style: { margin: '6px 0 0', fontSize: 13 } },
      'This is the provider account limit, not a rhobuilder limit. Top up with the provider, or connect a different key.',
    ),
    matched.message &&
      h(
        'p',
        { style: { ...MUTED_TEXT, margin: '6px 0 0', fontSize: 12 } },
        matched.message,
      ),
    catalogError &&
      h(
        'p',
        { role: 'status', style: { ...MUTED_TEXT, margin: '6px 0 0', fontSize: 12 } },
        'Billing links unavailable; connect or replace key.',
      ),
    links.length > 0 &&
      h(
        'div',
        { style: { display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8 } },
        links.map((link) =>
          h(
            'a',
            {
              key: link.href,
              href: link.href,
              target: '_blank',
              rel: 'noopener noreferrer',
              style: { fontSize: 12, color: LINK },
            },
            `${link.label} billing / usage`,
          ),
        ),
      ),
    h(
      'div',
      { style: { display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' } },
      h(
        'button',
        {
          type: 'button',
          style: { ...BUTTON, marginTop: 0, background: BRAND, color: '#ffffff', borderColor: BRAND },
          onClick: () => openProviderSetup(),
        },
        'Connect or replace key',
      ),
      h(
        'button',
        {
          type: 'button',
          style: { ...BUTTON, marginTop: 0 },
          onClick: () => matched.dismiss?.(),
        },
        'Dismiss',
      ),
    ),
  )
}

window.__ModuleLoader__.load({
  id: 'rhobuilder-dsh-ui',
  factory(require) {
    const react = require('react')
    React = react && react.createElement ? react : react.default
    return {
      inject: [
        'slots',
        'sessions',
        'connection',
        'uiWorkspace',
        'modelDirectories',
        'conversation',
        'remote',
        'remote.credentials',
        'remote.llm',
        'remote.session',
        'remote.settings',
        'layout',
      ],
      internals: {
        buildDesignDraft,
        formFromDesign,
        draftForSave,
        DesignComposer,
        ProjectStatus,
        ProjectRow,
        loadDesignIntoComposer,
        resetDesignComposer,
        designComposerSnapshot,
        subscribeDesignComposer,
        designReportView,
        evidenceView,
        copyText,
        fallbackCopy,
        CopyButton,
        credentialBadge,
        emptyStateCopy,
        configurationOps,
        providerModels,
        setupNeeds,
        walletMissing,
        walletLocked,
        providerActionLabel,
        providerSaveNotice,
        modelApplyBlocker,
        sessionCreateBlocker,
        classifyHealth,
        connectionBlockReason,
        sessionCardCopy,
        noticeCopy,
        noticeSurface,
        validateLaunchLink,
        openSignInLink,
        requestSignOut,
        noteUserSignOut,
        studioNoticeSnapshot,
        setStudioNoticePhase,
        mergeStudioNotice,
        probeStudio,
        ConnectionNotice,
        ConnectionNoticeView,
        withTimeout,
        runFaucetFlow,
        faucetCopy,
        loadAddressBalance,
        pickInjectedProvider,
        injectedProviderKind,
        injectedProviderLabel,
        requestInjectedAccounts,
        watchInjectedProvider,
        downloadKeystoreDocument,
        saveKeystoreDocument,
        ProvidersEmptyDialog,
        callWithin,
        SetupDialog,
        validEndpoint,
        gateReason,
        defaultSelection,
        StudioPanel,
        Readiness,
        About,
        SettingsTitle,
        QuotaNotice,
        quotaSelector,
        DocsButton,
        ModePanel,
        mergeModes,
        effectiveDefaultMode,
        SidebarFooterAction,
        SidebarPanellistActions,
        SidebarSessionAction,
        readinessStatus,
        modeNoticeFor,
        workModeStatus,
        networkStatus,
        sidebarMenuRows,
        sidebarFooterAria,
        sidebarDotStyle,
        NetworkCard,
        useDialogFocus,
        nextFocusIndex,
        trapTabKey,
        DIALOG_FOCUSABLE,
        palette: { brand: BRAND, ink: INK, link: LINK, error: ERROR, warn: WARN, ok: OK, muted: MUTED },
        withForceRefresh,
        providerChoice,
        pruneSessionTokens,
        studioToken,
        failureText,
        walletError,
        useSidebarData,
        sidebarSnapshot,
        sidebarRefresh,
        SIDEBAR_PATHS,
        openProviderSetup,
        closeProviderSetup,
        useProviderSetupFocus,
        providerRefs,
        billingLinks,
        hostedKeyCopy,
        WalletCard,
        safeLink,
      },
      apply(ctx) {
        browserCredentialsHydration = hydrateBrowserCredentials(ctx)
        const useStore = (store) =>
          React.useSyncExternalStore(
            (notify) => (store ? store.subscribe(notify) : () => {}),
            () => (store ? store.getSnapshot() : EMPTY_MODEL_STATE),
          )

        function directoryFor(sessionId) {
          if (sessionId === undefined) return undefined
          try {
            return ctx.modelDirectories.directoryFor(sessionId)
          } catch {
            return undefined
          }
        }

        function ComposerGate({ sessionId }) {
          const directory = React.useMemo(() => directoryFor(sessionId), [sessionId])
          const setupVersion = useProviderSetupVersion()
          const [loadError, setLoadError] = React.useState('')
          React.useEffect(() => {
            if (!directory) return
            void directory
              .load()
              .then(() => setLoadError(''))
              .catch((failure) =>
                setLoadError(String(failure?.message ?? failure ?? 'the load failed')),
              )
          }, [directory, setupVersion])
          const state = useStore(directory && directory.store)
          const [stalled, setStalled] = React.useState(false)
          React.useEffect(() => {
            if (state?.status !== 'idle' && state?.status !== 'loading') {
              setStalled(false)
              return undefined
            }
            const timer = setTimeout(() => setStalled(true), SETUP_PROBE_TIMEOUT_MS)
            return () => clearTimeout(timer)
          }, [state?.status, setupVersion, sessionId])
          const notice = useStudioNotice()
          const connectionReason = connectionBlockReason(notice.phase)
          const reason =
            connectionReason ||
            (directory ? gateReason(state, { stalled, loadError }) : undefined)
          React.useEffect(() => {
            if (sessionId === undefined) return
            ctx.conversation.blocks.set(
              sessionId,
              reason === undefined ? undefined : { reason },
            )
            return () => {
              ctx.conversation.blocks.set(sessionId, undefined)
            }
          }, [sessionId, reason])
          React.useEffect(() => {
            if (!directory) return
            const selection = defaultSelection(state)
            if (!selection) return
            void directory
              .select(selection)
              .then(() => setLoadError(''))
              .catch((failure) =>
                setLoadError(
                  String(failure?.message ?? failure ?? 'the default model could not be selected'),
                ),
              )
          }, [directory, state])
          return null
        }

        function SetupGate() {
          const [providers, setProviders] = React.useState(STUDIO_PROVIDERS)
          const [providerId, setProviderId] = React.useState('')
          const [keyValue, setKeyValue] = React.useState('')
          const [url, setUrl] = React.useState('')
          const [customEndpoint, setCustomEndpoint] = React.useState(false)
          const [model, setModel] = React.useState('')
          const [busy, setBusy] = React.useState(false)
          const [error, setError] = React.useState(undefined)
          const [notice, setNotice] = React.useState('')
          const [probe, setProbe] = React.useState({
            status: 'loading',
            routes: null,
            described: null,
            models: null,
            wallet: null,
            error: '',
          })
          const [configuredRefs, setConfiguredRefs] = React.useState([])
          const [describeError, setDescribeError] = React.useState('')
          const [dismissed, setDismissed] = React.useState(false)
          const [walletDismissed, setWalletDismissed] = React.useState(false)
          const [probeNonce, setProbeNonce] = React.useState(0)
          const manualOpen = useProviderSetupOpen()
          const focus = useProviderSetupFocus()

          React.useEffect(() => {
            let live = true
            if (manualOpen) {
              setDismissed(false)
              setWalletDismissed(false)
              setError(undefined)
              setKeyValue('')
            }
            setProbe((current) => ({ ...current, status: 'loading', error: '' }))
            void (async () => {
              let list
              try {
                list = await loadProviderCatalog(manualOpen === true || providers.length === 0)
              } catch (failure) {
                if (!live) return
                setProviders([])
                setProbe({
                  status: 'error',
                  routes: null,
                  described: null,
                  models: null,
                  wallet: null,
                  error: failure?.message
                    ? `Provider declarations could not load: ${failure.message}`
                    : 'Provider declarations could not load.',
                })
                return
              }
              if (!live) return
              setProviders(list)
              const wanted = providerChoice(list, providerSetupSlug, providerId)
              if (wanted) {
                setProviderId(wanted.slug)
                setUrl(wanted.baseURL)
                setModel(wanted.defaultModel || '')
                setCustomEndpoint(false)
              }
              const refs = providerRefs(list)
              await browserCredentialsHydration
              if (!live) return
              const results = await Promise.allSettled([
                callWithin(ctx?.remote?.llm, 'listProviders', 'provider routes'),
                refs.length
                  ? callWithin(ctx?.remote?.credentials, 'describe', 'credential status', [refs])
                  : Promise.resolve({ ok: false }),
                callWithin(ctx?.remote?.session, 'modelCatalog', 'the model catalog'),
                loadWallet('testnet', false).catch(() => null),
              ])
              if (!live) return
              const settled = (index, label) =>
                results[index].status === 'fulfilled'
                  ? results[index].value
                  : {
                      ok: false,
                      error: {
                        message: results[index].reason?.message || `${label} failed.`,
                      },
                    }
              const routes = settled(0, 'Provider routes')
              const described = settled(1, 'Credential status')
              const models = settled(2, 'The model catalog')
              const wallet = results[3].status === 'fulfilled' ? results[3].value : null
              if (described.ok) {
                setConfiguredRefs(
                  refs.filter((ref) => described.value?.[ref]?.configured === true),
                )
                setDescribeError('')
              } else {
                setDescribeError(
                  described.error?.message || 'Stored-key status is unavailable.',
                )
              }
              setProbe({
                status: 'ready',
                routes,
                described,
                models,
                wallet,
                error: models.ok
                  ? ''
                  : models.error?.message || 'The model catalog could not load.',
              })
            })()
            return () => {
              live = false
            }
          }, [manualOpen, probeNonce])

          const provider = providers.find((item) => item.slug === providerId) || providers[0]
          const chooseProvider = (slug) => {
            const next = providers.find((item) => item.slug === slug) || providers[0]
            if (!next) return
            setProviderId(next.slug)
            setUrl(next.baseURL)
            setModel(next.defaultModel || '')
            setCustomEndpoint(false)
            setError(undefined)
          }

          const modelsOk = probe.models?.ok === true
          const modelGroups = modelsOk ? (probe.models.value?.groups ?? []).length : 0
          const gatewayConfigured =
            probe.routes?.ok === true &&
            Array.isArray(probe.routes.value) &&
            probe.routes.value.some((route) => route?.id === 'rhobuilder-gateway')
          const catalogError =
            probe.status === 'error' || (probe.status === 'ready' && probe.models?.ok !== true)
          const needsArgs = {
            manualOpen,
            dismissed,
            walletDismissed,
            focus,
            probeReady: probe.status === 'ready' || probe.status === 'error',
            providersCount: providers.length,
            gatewayConfigured,
            modelsOk,
            modelGroups,
            catalogError,
            wallet: probe.wallet,
          }
          const needs = setupNeeds(needsArgs)

          const retry = () => setProbeNonce((value) => value + 1)
          const skip = () => {
            setDismissed(true)
            setWalletDismissed(true)
            setNotice('')
            closeProviderSetup()
          }
          const skipProvider = () => {
            setDismissed(true)
            setNotice(
              'Provider skipped for now; readiness keeps a warning until one is configured.',
            )
          }
          const skipWallet = () => {
            setWalletDismissed(true)
            if (!needs.providerNeeded) {
              setDismissed(true)
              closeProviderSetup()
            } else {
              setNotice('Wallet skipped for now; readiness keeps a warning until one exists.')
            }
          }

          const submit = async () => {
            if (!provider) {
              setError('Provider declarations are unavailable. Retry first.')
              return
            }
            const key = keyValue.trim()
            const endpoint = customEndpoint || !provider.baseURL ? url.trim() : provider.baseURL
            const keyConfigured = configuredRefs.includes(provider.ref)
            if (!keyConfigured && key.length === 0) {
              setError(KEY_REQUIRED_ERROR)
              return
            }
            if (key.length > 0 && !LEGAL_API_KEY.test(key)) {
              setError('The API key contains characters DSH cannot store.')
              return
            }
            if (!validEndpoint(endpoint)) {
              setError('Enter an http(s) endpoint without credentials, query or fragment.')
              return
            }
            if (provider.slug === 'custom' && !model.trim()) {
              setError('Enter the gateway model id.')
              return
            }
            setBusy(true)
            setError(undefined)
            setNotice('')
            const browserMode = browserCredentialsMode
            try {
              const written = await ctx.remote.settings.mutate(
                provider.ns,
                configurationOps(provider, endpoint, model.trim()),
                undefined,
              )
              if (!written.ok) {
                setError(written.error?.message || 'The provider could not be saved.')
                return
              }
              if (key.length > 0) {
                const stored = await ctx.remote.credentials.set(provider.ref, key)
                if (!stored.ok) {
                  setError(stored.error?.message || 'The key could not be stored.')
                  return
                }
                if (browserMode === true || (browserMode === null && (await browserCredentialMode()))) {
                  writeBrowserCredential(provider.ref, key)
                }
              }
              preferredProvider = provider.provider
              setKeyValue('')
              const [models, wallet] = await Promise.all([
                callWithin(ctx?.remote?.session, 'modelCatalog', 'the model catalog'),
                loadWallet('testnet', false).catch(() => null),
              ])
              const savedModelsOk = models?.ok === true
              const savedGroups = savedModelsOk ? (models.value?.groups ?? []).length : 0
              const next = setupNeeds({
                ...needsArgs,
                probeReady: true,
                modelsOk: savedModelsOk,
                modelGroups: savedGroups,
                catalogError: !savedModelsOk,
                wallet,
              })
              setProbe((current) => ({
                ...current,
                status: 'ready',
                models,
                wallet,
                error: savedModelsOk
                  ? ''
                  : models?.error?.message || 'The model catalog could not load.',
              }))
              if (key.length > 0) {
                setConfiguredRefs((current) => [...new Set([...current, provider.ref])])
              }
              setNotice(
                providerSaveNotice(provider, {
                  storedKey: key.length > 0,
                  keptKey: key.length === 0 && keyConfigured,
                  modelsOk: savedModelsOk,
                  walletMissing: next.walletMissing,
                }),
              )
              bumpProviderSetupVersion()
              if (next.complete && !manualOpen) closeProviderSetup()
            } catch (failure) {
              setError(failure && failure.message ? failure.message : 'The provider could not be saved.')
            } finally {
              setBusy(false)
            }
          }

          const onWalletChanged = (nextWallet) => {
            const wallet = nextWallet ?? probe.wallet
            setProbe((current) => ({ ...current, wallet }))
            const next = setupNeeds({ ...needsArgs, wallet })
            if (next.complete) {
              setNotice('Provider and wallet are ready.')
              setDismissed(false)
              setWalletDismissed(false)
              if (!manualOpen) closeProviderSetup()
              return
            }
            if (next.walletMissing) {
              setNotice('')
              return
            }
            setNotice(
              next.providerNeeded
                ? dismissed
                  ? 'Wallet ready. The provider path was skipped; readiness keeps a warning until a model is configured.'
                  : 'Wallet ready. Connect a model provider above to finish.'
                : 'Wallet ready for deploy planning.',
            )
            if (!next.providerNeeded) {
              setDismissed(true)
              closeProviderSetup()
            }
          }

          if (!needs.open) return null
          if (providers.length === 0) {
            return h(ProvidersEmptyDialog, {
              ctx,
              error: probe.error || error,
              wallet: probe.wallet,
              walletMissing: needs.walletMissing,
              focus,
              showProvider: dismissed !== true,
              walletDismissed,
              onRetry: retry,
              onSkipProvider: skipProvider,
              onClose: skip,
              onSkipWallet: needs.walletMissing ? skipWallet : undefined,
              onWalletChanged,
            })
          }
          return h(SetupDialog, {
            ctx,
            providers,
            provider,
            keyValue,
            keyConfigured: provider ? configuredRefs.includes(provider.ref) : false,
            endpoint: customEndpoint || !provider?.baseURL ? url : provider.baseURL,
            customEndpoint,
            model,
            busy,
            error,
            notice,
            title: needs.title,
            subtitle: needs.subtitle,
            browserCredentials: browserCredentialsMode === true,
            sections: needs.sections,
            probeError: probe.error,
            describeError,
            wallet: probe.wallet,
            walletMissing: needs.walletMissing,
            focus,
            onProvider: chooseProvider,
            onKey: setKeyValue,
            onEndpoint: setUrl,
            onToggleEndpoint: () => setCustomEndpoint(true),
            onModel: setModel,
            onSubmit: submit,
            onClose: skip,
            onRetry: retry,
            onSkip: skip,
            onSkipProvider: skipProvider,
            onSkipWallet: needs.walletMissing ? skipWallet : undefined,
            onWalletChanged,
          })
        }
        SetupGate.Dialog = SetupDialog
        SetupGate.configurationOps = configurationOps
        SetupGate.validEndpoint = validEndpoint

        const register = (slot, meta, component) =>
          ctx.slots.inject(slot, () => ctx.slots.register(meta, component))
        // An older DSH build without a sidebar seat keeps the rest of the studio working.
        const registerOptional = (slot, meta, component) => {
          try {
            register(slot, meta, component)
          } catch {
            // The seat is unavailable; its surface is simply absent.
          }
        }
        register('shell.overlay', { name: 'shell.overlay', id: 'rhobuilder-provider-setup', order: -1000 }, SetupGate)
        register(
          'shell.overlay',
          { name: 'shell.overlay', id: 'rhobuilder-connection', order: -900 },
          (props) => h(ConnectionNotice, { ...props, ctx }),
        )
        try {
          ctx.slots.inject('shell.quota-notice', () =>
            ctx.slots.register(
              { name: 'shell.quota-notice', select: quotaSelector },
              QuotaNotice,
            ),
          )
        } catch {
          // Older DSH builds have no quota-notice chain; the stock toast remains.
        }
        register(
          'conversation.input.dock',
          { name: 'conversation.input.dock', id: 'rhobuilder-composer-gate', order: 1000 },
          ComposerGate,
        )
        register('conversation.hero.frame', { name: 'conversation.hero.frame', id: 'rhobuilder-hero', order: -100 }, Hero)
        register(
          'conversation.hero.options',
          { name: 'conversation.hero.options', id: 'rhobuilder-starters', order: 100, label: 'Rhobuilder starters' },
          Starters,
        )
        // DSH's General entry owns the default Settings title at priority 0; a lower
        // priority shadows it through the supported slot without replacing the shell.
        try {
          ctx.slots.inject('settings.header', () =>
            ctx.slots.register(
              { name: 'settings.header', priority: -10 },
              SettingsTitle,
            ),
          )
        } catch {
          // A build without the settings shell keeps its own title.
        }
        register('sidebar.brand.mark', { name: 'sidebar.brand.mark' }, BrandMark)
        register('sidebar.brand.name', { name: 'sidebar.brand.name' }, () =>
          h('span', { style: { fontWeight: 700, color: INK } }, 'rhobuilder'),
        )
        register(
          'sidebar.panellist',
          { name: 'sidebar.panellist', id: 'rhobuilder-studio', order: 9, label: 'Studio' },
          () =>
            h('img', {
              src: '/rhobuilder-ui/rhobuilder-mark.svg',
              alt: 'Studio',
              width: 22,
              height: 22,
            }),
        )
        register(
          'main',
          { name: 'main', key: 'rhobuilder-studio' },
          (props) => h('div', { style: SCROLL_PAGE }, h(StudioPanel, { ...props, ctx })),
        )
        register(
          'sidebar.panellist',
          { name: 'sidebar.panellist', id: 'rhobuilder', order: 10, label: 'Rhobuilder' },
          () =>
            h('img', {
              src: '/rhobuilder-ui/rhobuilder-mark.svg',
              alt: 'rhobuilder',
              width: 22,
              height: 22,
            }),
        )
        register(
          'main',
          { name: 'main', key: 'rhobuilder' },
          (props) => h('div', { style: SCROLL_PAGE }, h(Dashboard, { ...props, ctx })),
        )
        register(
          'settings.section',
          {
            name: 'settings.section',
            id: 'rhobuilder-about',
            order: 80,
            label: 'Rhobuilder settings',
          },
          (props) => h(About, { ...props, ctx }),
        )
        // Additive sidebar surfaces: More-menu rows, a footer status button and a mode chip.
        // The single-occupant toggle badge and account-notice seats are deliberately not claimed.
        registerOptional(
          'sidebar.panellist.actions',
          { name: 'sidebar.panellist.actions', id: 'rhobuilder-more', order: 100, label: 'Rhobuilder actions' },
          (props) => h(SidebarPanellistActions, { ...props, ctx }),
        )
        registerOptional(
          'sidebar.footer.action',
          { name: 'sidebar.footer.action', id: 'rhobuilder-status', order: 100, label: 'Rhobuilder readiness' },
          (props) => h(SidebarFooterAction, { ...props, ctx }),
        )
        registerOptional(
          'sidebar.session.action',
          { name: 'sidebar.session.action', id: 'rhobuilder-mode' },
          (props) => h(SidebarSessionAction, { ...props, ctx }),
        )
      },
    }
  },
})
