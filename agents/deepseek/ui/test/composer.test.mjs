import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadClient } from './harness.mjs'

const BOOKING = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../fixtures/designs/booking.json', import.meta.url)), 'utf8'),
)

function stubFetch(handler) {
  const calls = []
  const fetch = async (path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null
    const call = { path, body, options }
    calls.push(call)
    const result = (await handler(call)) ?? {}
    return {
      ok: result.ok ?? true,
      status: result.status ?? 200,
      json: async () => result.json ?? {},
    }
  }
  return { fetch, calls }
}

function clientWith(fetch) {
  return loadClient({ fetch })
}

test('a double-click on Validate sends one request and disables the button', async () => {
  let release
  const { fetch, calls } = stubFetch(
    () => new Promise((resolve) => (release = resolve)),
  )
  const client = clientWith(fetch)
  const root = client.render(client.internals.DesignComposer)
  const validate = root.button('Validate draft')
  assert.ok(validate)
  await root.act(async () => {
    validate.props.onClick()
    validate.props.onClick()
  })
  assert.equal(calls.filter((call) => call.path.endsWith('/design-validate')).length, 1)
  assert.equal(root.button('Validate draft').props.disabled, true)
  release({ ok: true, status: 200, json: { ok: true, verdict: 'pass' } })
  await root.act(async () => {})
  assert.match(root.text(), /Design valid/)
  assert.equal(root.button('Validate draft').props.disabled, false)
})

test('a double-click on Save sends one request and reports the saved path', async () => {
  const { fetch, calls } = stubFetch((call) => {
    if (call.path.endsWith('/design-validate')) {
      return { json: { ok: true, verdict: 'pass' } }
    }
    return { json: { ok: true, path: 'designs/my-dapp.json' } }
  })
  const client = clientWith(fetch)
  const root = client.render(client.internals.DesignComposer)
  await root.act(async () => {
    root.button('Validate draft').props.onClick()
  })
  const save = root.button('Save design.json')
  await root.act(async () => {
    save.props.onClick()
    save.props.onClick()
  })
  assert.equal(calls.filter((call) => call.path.endsWith('/design-save')).length, 1)
  assert.match(root.text(), /Saved to designs\/my-dapp.json/)
})

test('a validate failure is labelled a design check, not a save', async () => {
  const { fetch } = stubFetch(() => ({ ok: false, status: 500, json: { error: 'gate unavailable' } }))
  const client = clientWith(fetch)
  const root = client.render(client.internals.DesignComposer)
  await root.act(async () => {
    root.button('Validate draft').props.onClick()
  })
  assert.match(root.text(), /Design check failed: gate unavailable/)
  assert.doesNotMatch(root.text(), /Save failed/)
})

test('a loaded design is shown and posted unchanged until an edit', async () => {
  const { fetch, calls } = stubFetch(() => ({ json: { ok: true, verdict: 'pass' } }))
  const client = clientWith(fetch)
  const root = client.render(client.internals.DesignComposer)
  await root.act(async () => {
    client.internals.loadDesignIntoComposer({
      path: 'designs/bookable-service.json',
      design: BOOKING,
    })
  })
  assert.match(root.text(), /Loaded designs\/bookable-service\.json/)
  const inputs = root.findAll((node) => node.type === 'input')
  assert.ok(inputs.some((input) => input.props.value === 'Bookable Service'))
  assert.ok(inputs.some((input) => input.props.value === 'bookable-service'))
  await root.act(async () => {
    root.button('Validate draft').props.onClick()
  })
  const validate = calls.find((call) => call.path.endsWith('/design-validate'))
  assert.deepEqual(validate.body, BOOKING)
})

test('an edit marks the draft dirty and rebuilds it for validation', async () => {
  const { fetch, calls } = stubFetch(() => ({ json: { ok: true, verdict: 'pass' } }))
  const client = clientWith(fetch)
  const root = client.render(client.internals.DesignComposer)
  await root.act(async () => {
    client.internals.loadDesignIntoComposer({
      path: 'designs/bookable-service.json',
      design: BOOKING,
    })
  })
  const name = root
    .findAll((node) => node.type === 'input')
    .find((input) => input.props.value === 'Bookable Service')
  await root.act(async () => {
    name.props.onChange({ target: { value: 'Edited Service' } })
  })
  assert.match(root.text(), /Unsaved changes/)
  assert.match(root.text(), /Editing rebuilds the draft from this form/)
  await root.act(async () => {
    root.button('Validate draft').props.onClick()
  })
  const validate = calls.find((call) => call.path.endsWith('/design-validate'))
  assert.equal(validate.body.app.name, 'Edited Service')
  assert.notDeepEqual(validate.body, BOOKING)
})

test('a dirty loaded design warns before unload and clears the warning on save', async () => {
  const listeners = []
  const window = {
    addEventListener: (type, handler) => listeners.push({ action: 'add', type, handler }),
    removeEventListener: (type) => listeners.push({ action: 'remove', type }),
  }
  const { fetch } = stubFetch((call) => {
    if (call.path.endsWith('/design-validate')) {
      return { json: { ok: true, verdict: 'pass' } }
    }
    return { json: { ok: true, path: 'designs/bookable-service.json' } }
  })
  const client = loadClient({ fetch, window })
  const root = client.render(client.internals.DesignComposer)
  await root.act(async () => {
    client.internals.loadDesignIntoComposer({
      path: 'designs/bookable-service.json',
      design: BOOKING,
    })
  })
  const name = root
    .findAll((node) => node.type === 'input')
    .find((input) => input.props.value === 'Bookable Service')
  await root.act(async () => {
    name.props.onChange({ target: { value: 'Edited Service' } })
  })
  assert.ok(listeners.some((entry) => entry.action === 'add' && entry.type === 'beforeunload'))
  await root.act(async () => {
    root.button('Validate draft').props.onClick()
  })
  await root.act(async () => {
    root.button('Save design.json').props.onClick()
  })
  assert.ok(
    listeners.some((entry) => entry.action === 'remove' && entry.type === 'beforeunload'),
  )
})

test('Plan scaffold uses the saved design path', async () => {
  const { fetch, calls } = stubFetch((call) => {
    if (call.path.endsWith('/design-validate')) {
      return { json: { ok: true, verdict: 'pass' } }
    }
    if (call.path.endsWith('/design-save')) {
      return { json: { ok: true, path: 'designs/my-dapp.json' } }
    }
    return { json: { ok: true, count: 4, note: 'Plan only.' } }
  })
  const client = clientWith(fetch)
  const root = client.render(client.internals.DesignComposer)
  await root.act(async () => {
    root.button('Validate draft').props.onClick()
  })
  await root.act(async () => {
    root.button('Save design.json').props.onClick()
  })
  await root.act(async () => {
    root.button('Plan scaffold (no writes)').props.onClick()
  })
  const plan = calls.find((call) => call.path.includes('/scaffold-plan'))
  assert.match(plan.path, /designPath=designs%2Fmy-dapp\.json/)
  assert.match(root.text(), /Plan: 4 file\(s\), no writes/)
})

test('a workspace row loads a saved design into the composer', async () => {
  const { fetch, calls } = stubFetch(() => ({
    json: { ok: true, path: 'designs/bookable-service.json', design: BOOKING },
  }))
  const client = clientWith(fetch)
  const root = client.render(client.internals.ProjectRow, {
    row: {
      source: 'workspace',
      slug: 'bookable-service',
      name: 'Bookable Service',
      file: 'designs/bookable-service.json',
      badges: [],
    },
  })
  await root.act(async () => {
    root.button('Load into composer').props.onClick()
  })
  const load = calls.find((call) => call.path.includes('/design-load'))
  assert.match(load.path, /path=designs%2Fbookable-service\.json/)
  const snapshot = client.internals.designComposerSnapshot()
  assert.equal(snapshot.load.path, 'designs/bookable-service.json')
  assert.equal(snapshot.load.design.app.slug, 'bookable-service')
  assert.match(root.text(), /Loaded into the design composer/)
})

test('a workspace row plans the scaffold without writing', async () => {
  const { fetch, calls } = stubFetch(() => ({
    json: { ok: true, count: 3, note: 'Plan only.' },
  }))
  const client = clientWith(fetch)
  const root = client.render(client.internals.ProjectRow, {
    row: {
      source: 'workspace',
      slug: 'bookable-service',
      name: 'Bookable Service',
      file: 'designs/bookable-service.json',
      badges: [],
    },
  })
  await root.act(async () => {
    root.button('Plan scaffold (no writes)').props.onClick()
  })
  const plan = calls.find((call) => call.path.includes('/scaffold-plan'))
  assert.match(plan.path, /designPath=designs%2Fbookable-service\.json/)
  assert.match(root.text(), /Plan: 3 file\(s\), no writes/)
})
