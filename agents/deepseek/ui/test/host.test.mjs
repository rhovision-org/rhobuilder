import assert from 'node:assert/strict'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { apply } from '../index.js'

const FAKE_CLI = `#!/usr/bin/env node
let input = ''
process.stdin.on('data', (chunk) => { input += chunk })
process.stdin.on('end', () => {
  const argv = process.argv.join(' ')
  const parts = process.argv.slice(2)
  try {
    require('node:fs').appendFileSync(
      require('node:path').join(__dirname, 'argv.log'),
      parts.join(' ') + '\\n',
    )
  } catch {}
  const failUsage = (message) => {
    process.stdout.write(JSON.stringify({
      schema: 'rhobuilder.error/v1',
      ok: false,
      error: { type: 'Usage', message, hint: 'fix the argv' },
    }))
    process.exit(2)
  }
  const walletAt = parts.indexOf('wallet')
  if (walletAt >= 0) {
    const action = parts[walletAt + 1]
    if (action === 'address' && !parts.includes('--eth')) {
      failUsage('wallet address needs --eth')
    }
    if (action === 'balance' && !parts.includes('--address') && !parts.includes('--password-stdin')) {
      failUsage('wallet balance needs --address or --password-stdin')
    }
    if (action === 'fund' && parts.includes('--address')) {
      if (!parts.includes('--plan') && !parts.includes('--execute')) {
        failUsage('wallet fund needs --plan or --execute')
      }
      if (
        parts.includes('--execute') &&
        (!parts.includes('--allow-live') || !parts.includes('--confirm'))
      ) {
        failUsage('wallet fund --execute needs --allow-live and --confirm')
      }
    }
    if (action === 'export-keystore') {
      if (!parts.includes('--password-stdin') || input.trim().length === 0) {
        failUsage('wallet export-keystore needs --password-stdin')
      }
    }
    if (input.includes('hint-test')) {
      process.stdout.write(JSON.stringify({
        schema: 'rhobuilder.error/v1',
        ok: false,
        error: {
          type: 'WrongPassword',
          message: 'bad password',
          hint: 'Use the wallet password you chose.',
        },
      }))
      process.exit(1)
    }
    const value = {
      schema: 'rhobuilder.wallet-' + action + '/v1',
      ok: true,
      path: 'wallet.json',
      address: '1111test',
      ethAddress: 'eth-test',
    }
    if (action === 'status') value.configured = false
    if (action === 'address') value.address = '1111derived'
    if (action === 'balance') {
      value.address = '1111test'
      value.balanceDrops = 123
      value.balanceRev = 0.00000123
    }
    if (action === 'fund') {
      if (parts.includes('--plan')) {
        value.confirmation = 'faucet-token'
      } else {
        value.amount = 30000000
        value.deployId = 'faucet-deploy'
        value.faucet = { deployId: 'faucet-deploy', amount: 30000000 }
      }
    }
    if (action === 'export-keystore') {
      value.document = '{"version":3,"address":"eth-test","crypto":{"cipher":"aes-128-ctr"}}'
    }
    process.stdout.write(JSON.stringify(value))
    process.exit(0)
  }
  if (parts.includes('deploy') && parts.includes('plan')) {
    process.stdout.write(JSON.stringify({
      schema: 'rhobuilder.deploy-plan/v1',
      ok: true,
      planDigest: 'plan-digest',
      confirmation: 'deploy-token',
      app: 'test-app',
    }))
    process.exit(0)
  }
  if (parts.includes('deploy') && parts.includes('execute')) {
    process.stdout.write(JSON.stringify({
      schema: 'rhobuilder.deploy-execute/v1',
      ok: true,
      status: 'executed',
      app: 'test-app',
    }))
    process.exit(0)
  }
  if (argv.includes('baseline') && argv.includes('preflight')) {
    process.stdout.write(JSON.stringify({
      schema: 'rhobuilder.baseline-preflight/v1',
      ok: false,
      blockers: [{ kind: 'missing-root', detail: 'r-gen is missing', hint: 'resolve the campaign' }],
    }))
    process.exit(0)
  }
  const bad = (argv + ' ' + input).includes('duplicate-escrow')
  const value = {
    schema: 'rhobuilder.design-check/v1',
    ok: !bad,
    verdict: bad ? 'refuse' : 'pass',
    app: { name: 'Draft', slug: bad ? 'duplicate-escrow' : 'bookable-service' },
    validation: { schema: 'rhobuilder.design-validation/v1', ok: !bad, checks: [] },
    reuse: {
      schema: 'rhobuilder.reuse-report/v1',
      verdict: bad ? 'refuse' : 'pass',
      ok: !bad,
      checks: [],
      conflicts: bad ? [{ component: 'escrow', primitive: 'rsure.policy', detail: 'already registered' }] : [],
      missing: [],
      reuse: [],
      extend: [],
      new: [],
    },
    owed: [],
    writes: false,
    source: 'stdin',
  }
  process.stdout.write(JSON.stringify(value))
  process.exit(bad ? 2 : 0)
})
`

function fakeCli() {
  const directory = mkdtempSync(join(tmpdir(), 'rhobuilder-ui-cli-'))
  const path = join(directory, 'rhobuilder')
  writeFileSync(path, FAKE_CLI, { mode: 0o755 })
  chmodSync(path, 0o755)
  return path
}

function harness({
  admit = () => ({ rejection: 401 }),
  workspace = process.cwd(),
  command = '/usr/bin/rhobuilder',
  providers = [],
  skills = [],
  families = {},
  skillProfiles = {},
  defaults = {},
  dshHome = '',
  credentialStore = '',
  storedKeyRefs = [],
  legacyKeyHome = '',
  modes = {},
  readiness = null,
  docsRoot = '',
  hosted = false,
  publicUrl = '',
  accountUrl = '',
  idleMinutes = 0,
  wallet = { path: '', configured: false },
  memoryCredentials = false,
  credentials = null,
} = {}) {
  const routes = []
  let tap
  const ctx = {
    webServer: {
      tapIndex(transform) {
        tap = transform
        return () => {}
      },
      register(route) {
        routes.push(route)
        return () => {}
      },
    },
    connection: { admit },
    ...(credentials ? { credentials } : {}),
  }
  apply(ctx, {
    command,
    args: [],
    cwd: process.cwd(),
    registry: new URL('../../../../registry', import.meta.url).pathname,
    workspace,
    providers,
    skills,
    families,
    skillProfiles,
    defaults,
    dshHome,
    credentialStore,
    storedKeyRefs,
    legacyKeyHome,
    hosted,
    publicUrl,
    accountUrl,
    idleMinutes,
    wallet,
    modes,
    memoryCredentials,
    ...(readiness ? { readiness } : {}),
    ...(docsRoot ? { docsRoot } : {}),
  })
  return { tap, routes, ctx }
}

function response() {
  return {
    status: 0,
    headers: {},
    body: '',
    writeHead(status, headers) {
      this.status = status
      this.headers = headers ?? {}
    },
    end(body) {
      this.body = body ?? ''
      this.done?.()
    },
  }
}

function call(route, url, { method = 'GET', headers = {}, body = '' } = {}) {
  return new Promise((resolve) => {
    const res = response()
    res.done = () => resolve(res)
    const request = Readable.from(body ? [body] : [])
    request.url = url
    request.method = method
    request.headers = headers
    route.handler(request, res)
  })
}

test('the index tap sets the rhobuilder title, favicon and description', () => {
  const { tap } = harness()
  const html = tap('<!doctype html><html><head><title>DeepSeek Harness</title><link rel="icon" href="old.svg"></head><body></body></html>')
  assert.match(html, /<title>rhobuilder — rholo dApp studio<\/title>/)
  assert.match(html, /rhobuilder-favicon\.svg/)
  assert.match(html, /rhobuilder — design, reuse, scaffold and test/)
  assert.doesNotMatch(html, /DeepSeek Harness<\/title>/)
})

test('studio providers are declarations only', async () => {
  const providers = [
    {
      slug: 'openai',
      label: 'OpenAI',
      route: 'llm-pi-ai',
      provider: 'openai',
      ns: 'llm-pi-ai',
      path: ['providers', 'openai'],
      ref: 'OPENAI_API_KEY',
      baseURL: 'https://api.openai.com/v1',
      api: 'openai-completions',
      defaultModel: 'gpt-5.5',
      models: ['gpt-5.5'],
      billingURL: 'https://platform.openai.com/usage',
      docsURL: 'https://platform.openai.com/docs',
    },
  ]
  const { routes } = harness({ admit: () => ({}), providers })
  const route = routes.find((item) => item.path === '/rhobuilder/api')
  const res = await call(route, '/rhobuilder/api/studio/providers')
  assert.equal(res.status, 200)
  const value = JSON.parse(res.body)
  assert.equal(value.schema, 'rhobuilder.studio-providers/v1')
  assert.deepEqual(value.providers, providers)
  assert.doesNotMatch(res.body, /apiKey|secret|sk-[A-Za-z0-9]/)
})

function pairFamily() {
  const skillFilesystem = {
    id: 'skill-filesystem',
    name: '@deepseek-ai/dsh-skill-filesystem',
    config: { includeDefaultRoots: true },
  }
  return {
    pair: {
      label: 'Pair',
      root: 'architect',
      children: ['reviewer'],
      maxDepth: 1,
      maxTasks: 8,
      presets: [
        {
          id: 'preset-rhobuilder-architect',
          name: '@deepseek-ai/dsh-agent-preset',
          config: {
            id: 'rhobuilder-architect',
            order: 10,
            plugins: [
              skillFilesystem,
              {
                id: 'tool-subagent',
                name: '@deepseek-ai/dsh-tool-subagent',
                config: { allowedAgentPresets: ['rhobuilder-reviewer'], maxDepth: 1 },
              },
            ],
          },
        },
        {
          id: 'preset-rhobuilder-reviewer',
          name: '@deepseek-ai/dsh-agent-preset',
          config: { id: 'rhobuilder-reviewer', order: 11, plugins: [skillFilesystem] },
        },
      ],
    },
  }
}

function modeConfig() {
  return {
    vibe: {
      label: 'Vibe coding',
      summary: 'demo',
      family: 'pair',
      skillProfile: 'vibe',
      demo: true,
      requires: ['node'],
      instructions: 'VIBE MODE TEXT — DEMO CODE',
    },
    sysdev: {
      label: 'Rholo SysDev',
      summary: 'formal',
      family: 'pair',
      skillProfile: 'sysdev',
      demo: false,
      requires: ['node', 'lean'],
      instructions: 'SYSDEV MODE TEXT',
    },
    'end-to-end': {
      label: 'End-to-end',
      summary: 'full',
      family: 'pair',
      skillProfile: 'core',
      demo: false,
      requires: ['node', 'docker'],
      instructions: 'END TO END MODE TEXT',
    },
  }
}

const STUDIO_SKILLS = [
  {
    name: 'rhobuilder-rholang',
    description: 'Write or review Rholang contracts.',
    path: 'skills/rhobuilder-rholang/SKILL.md',
  },
]

test('studio catalog describes skills, families and capabilities', async () => {
  const { routes } = harness({
    admit: () => ({}),
    skills: STUDIO_SKILLS,
    families: pairFamily(),
    skillProfiles: { core: ['rhobuilder-rholang'] },
    defaults: { family: 'pair', skillProfile: 'core' },
    dshHome: '~/.dsh',
    credentialStore: '~/.dsh/.credentials.yaml',
    storedKeyRefs: ['DEEPSEEK_API_KEY'],
    legacyKeyHome: '~/checkout/.dsh-home',
    hosted: true,
  })
  const route = routes.find((item) => item.path === '/rhobuilder/api')
  const res = await call(route, '/rhobuilder/api/studio/catalog')
  assert.equal(res.status, 200)
  const value = JSON.parse(res.body)
  assert.equal(value.schema, 'rhobuilder.studio-catalog/v1')
  assert.equal(value.skills.length, 1)
  assert.equal(value.families.pair.root, 'architect')
  assert.deepEqual(value.skillProfiles.core, ['rhobuilder-rholang'])
  assert.equal(value.hosted, true)
  assert.equal(value.dshHome, '~/.dsh')
  assert.equal(value.credentialStore, '~/.dsh/.credentials.yaml')
  assert.deepEqual(value.storedKeyRefs, ['DEEPSEEK_API_KEY'])
  assert.equal(value.legacyKeyHome, '~/checkout/.dsh-home')
  assert.equal(typeof value.capabilities.agentPresets, 'boolean')
  assert.doesNotMatch(res.body, /sk-[A-Za-z0-9]/)
})

test('studio catalog exposes public modes without instruction text', async () => {
  const { routes } = harness({ admit: () => ({}), modes: modeConfig() })
  const route = routes.find((item) => item.path === '/rhobuilder/api')
  const res = await call(route, '/rhobuilder/api/studio/catalog')
  assert.equal(res.status, 200)
  const value = JSON.parse(res.body)
  assert.equal(value.modes.vibe.label, 'Vibe coding')
  assert.equal(value.modes.sysdev.label, 'Rholo SysDev')
  assert.equal(value.modes['end-to-end'].label, 'End-to-end')
  assert.equal(value.modes.vibe.instructions, undefined)
  assert.doesNotMatch(res.body, /VIBE MODE TEXT|SYSDEV MODE TEXT/)
  assert.equal(value.lastMode, '')
})

test('end-to-end stays selectable with warnings and remembers the request', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rhobuilder-studio-'))
  const { routes } = harness({
    admit: () => ({}),
    workspace,
    modes: modeConfig(),
    readiness: {
      modes: {
        vibe: { available: true },
        sysdev: { available: false, missing: ['lean'], hint: 'install Lean' },
        'end-to-end': { available: false, missing: ['docker'], hint: 'install Docker' },
      },
    },
    skills: STUDIO_SKILLS,
    families: pairFamily(),
    skillProfiles: {
      vibe: ['rhobuilder-rholang'],
      sysdev: ['rhobuilder-rholang'],
      core: ['rhobuilder-rholang'],
    },
    defaults: { mode: 'end-to-end', family: 'pair', skillProfile: 'core' },
  })
  const route = routes.find((item) => item.path === '/rhobuilder/api')
  const res = await call(route, '/rhobuilder/api/studio/preset', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: 't1', mode: 'end-to-end', family: 'pair', skills: ['rhobuilder-rholang'] }),
  })
  assert.equal(res.status, 200)
  const value = JSON.parse(res.body)
  assert.equal(value.mode, 'end-to-end')
  assert.equal(value.requestedMode, 'end-to-end')
  assert.equal(value.downgraded, false)
  assert.equal(value.degraded, true)
  assert.deepEqual(value.missing, ['docker'])
  assert.equal(value.family, 'pair')
  const prefs = JSON.parse(
    readFileSync(join(workspace, '.dsh', 'studio', 'preferences.json'), 'utf8'),
  )
  assert.equal(prefs.lastMode, 'end-to-end')
  assert.ok(existsSync(join(workspace, '.dsh', 'skills', 'rhobuilder-mode', 'SKILL.md')))
})

test('SysDev starts with warnings instead of being refused', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rhobuilder-studio-'))
  const { routes } = harness({
    admit: () => ({}),
    workspace,
    modes: modeConfig(),
    readiness: {
      modes: {
        vibe: { available: true },
        sysdev: { available: false, missing: ['lean', 'lake'], hint: 'install Lean' },
        'end-to-end': { available: false, missing: ['docker'], hint: 'install Docker' },
      },
    },
    skills: STUDIO_SKILLS,
    families: pairFamily(),
    skillProfiles: { core: ['rhobuilder-rholang'] },
    defaults: { mode: 'vibe', family: 'pair', skillProfile: 'core' },
  })
  const route = routes.find((item) => item.path === '/rhobuilder/api')
  const res = await call(route, '/rhobuilder/api/studio/preset', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: 't2', mode: 'sysdev', family: 'pair', skills: ['rhobuilder-rholang'] }),
  })
  assert.equal(res.status, 200)
  const value = JSON.parse(res.body)
  assert.equal(value.ok, true)
  assert.equal(value.mode, 'sysdev')
  assert.equal(value.degraded, true)
  assert.deepEqual(value.missing, ['lean', 'lake'])
  const prefs = JSON.parse(
    readFileSync(join(workspace, '.dsh', 'studio', 'preferences.json'), 'utf8'),
  )
  assert.equal(prefs.lastMode, 'sysdev')
  assert.ok(existsSync(join(workspace, '.dsh', 'studio', 'sessions', 't2')))
})

test('unknown work modes are rejected before any session write', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rhobuilder-studio-'))
  const { routes } = harness({
    admit: () => ({}),
    workspace,
    modes: modeConfig(),
    readiness: { modes: { vibe: { available: true } } },
    skills: STUDIO_SKILLS,
    families: pairFamily(),
    skillProfiles: { core: ['rhobuilder-rholang'] },
  })
  const route = routes.find((item) => item.path === '/rhobuilder/api')
  const res = await call(route, '/rhobuilder/api/studio/preset', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: 't3', mode: 'not-a-mode', family: 'pair' }),
  })
  assert.equal(res.status, 400)
  assert.equal(existsSync(join(workspace, '.dsh', 'studio', 'preferences.json')), false)
})

test('the devnet action refuses a request without explicit confirmation', async () => {
  const { routes } = harness({ admit: () => ({}) })
  const route = routes.find((item) => item.path === '/rhobuilder/api')
  const res = await call(route, '/rhobuilder/api/studio/devnet', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'up' }),
  })
  assert.equal(res.status, 400)
  const value = JSON.parse(res.body)
  assert.match(value.error, /confirm/)
})

test('studio status reports capability probes', async () => {
  const { routes } = harness({ admit: () => ({}) })
  const route = routes.find((item) => item.path === '/rhobuilder/api')
  const res = await call(route, '/rhobuilder/api/studio/status')
  assert.equal(res.status, 200)
  const value = JSON.parse(res.body)
  assert.equal(value.schema, 'rhobuilder.studio-status/v1')
  assert.equal(value.capabilities.agentPresets, false)
  assert.equal(value.capabilities.skills, true)
})

test('studio preset materializes skills and binds a token', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rhobuilder-studio-'))
  const { routes } = harness({
    admit: () => ({}),
    workspace,
    skills: STUDIO_SKILLS,
    families: pairFamily(),
  })
  const route = routes.find((item) => item.path === '/rhobuilder/api')
  const headers = { 'content-type': 'application/json' }
  const preset = await call(route, '/rhobuilder/api/studio/preset', {
    method: 'POST',
    headers,
    body: JSON.stringify({ token: 't1', family: 'pair', skills: ['rhobuilder-rholang'] }),
  })
  assert.equal(preset.status, 200)
  const value = JSON.parse(preset.body)
  assert.equal(value.ok, true)
  assert.equal(value.fallback, true)
  assert.equal(value.agentPreset, 'rhobuilder-architect')
  assert.deepEqual(value.skills.sort(), ['rhobuilder-build', 'rhobuilder-rholang'].sort())
  assert.ok(existsSync(join(workspace, '.dsh', 'skills', 'rhobuilder-rholang', 'SKILL.md')))

  const skills = await call(route, '/rhobuilder/api/studio/skills', {
    method: 'POST',
    headers,
    body: JSON.stringify({ token: 't1', skills: ['rhobuilder-rholang', 'rhobuilder-build'] }),
  })
  assert.equal(skills.status, 200)
  assert.equal(JSON.parse(skills.body).applies, 'next-turn')

  const bound = await call(route, '/rhobuilder/api/studio/bind', {
    method: 'POST',
    headers,
    body: JSON.stringify({ token: 't1', sessionId: 'session-1' }),
  })
  assert.equal(bound.status, 200)
  assert.equal(JSON.parse(bound.body).sessionId, 'session-1')

  const removed = await call(route, '/rhobuilder/api/studio/preset?token=t1', {
    method: 'DELETE',
  })
  assert.equal(removed.status, 200)
  assert.equal(JSON.parse(removed.body).removed, true)
})

test('studio skill routes refuse traversal and unknown names', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rhobuilder-studio-'))
  const { routes } = harness({
    admit: () => ({}),
    workspace,
    skills: STUDIO_SKILLS,
    families: pairFamily(),
  })
  const route = routes.find((item) => item.path === '/rhobuilder/api')
  const headers = { 'content-type': 'application/json' }
  const escape = await call(route, '/rhobuilder/api/studio/preset', {
    method: 'POST',
    headers,
    body: JSON.stringify({ token: '../escape', family: 'pair', skills: [] }),
  })
  assert.equal(escape.status, 400)
  const unknown = await call(route, '/rhobuilder/api/studio/preset', {
    method: 'POST',
    headers,
    body: JSON.stringify({ token: 't2', family: 'pair', skills: ['../etc/passwd'] }),
  })
  assert.equal(unknown.status, 400)
  const family = await call(route, '/rhobuilder/api/studio/preset', {
    method: 'POST',
    headers,
    body: JSON.stringify({ token: 't2', family: 'missing', skills: [] }),
  })
  assert.equal(family.status, 400)
})

test('studio skill roots refuse symlink escapes before writing', async () => {
  for (const link of ['token', 'skills']) {
    const workspace = mkdtempSync(join(tmpdir(), 'rhobuilder-studio-'))
    const outside = mkdtempSync(join(tmpdir(), 'rhobuilder-outside-'))
    const { routes } = harness({
      admit: () => ({}),
      workspace,
      skills: STUDIO_SKILLS,
      families: pairFamily(),
    })
    const route = routes.find((item) => item.path === '/rhobuilder/api')
    const headers = { 'content-type': 'application/json' }
    if (link === 'token') {
      const sessions = join(workspace, '.dsh', 'studio', 'sessions')
      mkdirSync(sessions, { recursive: true })
      symlinkSync(outside, join(sessions, 't1'))
    } else {
      const tokenRoot = join(workspace, '.dsh', 'studio', 'sessions', 't1')
      mkdirSync(tokenRoot, { recursive: true })
      symlinkSync(outside, join(tokenRoot, 'skills'))
    }
    const preset = await call(route, '/rhobuilder/api/studio/preset', {
      method: 'POST',
      headers,
      body: JSON.stringify({ token: 't1', family: 'pair', skills: ['rhobuilder-rholang'] }),
    })
    assert.equal(preset.status, 400, link)
    assert.equal(existsSync(join(outside, 'rhobuilder-rholang')), false, link)
  }
})

test('memory credential mode purges legacy file refs and never writes keys to disk', async () => {
  const fileStore = new Map([['DEEPSEEK_API_KEY', 'legacy-canary']])
  const fileOps = []
  const notified = []
  const credentials = {
    async resolve(ref) {
      return fileStore.has(ref)
        ? { value: fileStore.get(ref), source: 'file' }
        : undefined
    },
    async describe(ref) {
      return fileStore.has(ref)
        ? { configured: true, source: 'file', writable: true }
        : { configured: false, writable: true }
    },
    async set(ref, value) {
      fileOps.push(['set', ref])
      fileStore.set(ref, value)
    },
    async unset(ref) {
      fileOps.push(['unset', ref])
      fileStore.delete(ref)
    },
    notifyUpdated(ref) {
      notified.push(ref)
    },
  }
  const { routes, ctx } = harness({
    admit: () => ({}),
    memoryCredentials: true,
    credentials,
    providers: [{ slug: 'deepseek', label: 'DeepSeek', ref: 'DEEPSEEK_API_KEY', ns: 'llm-deepseek', path: [] }],
  })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(fileOps, [['unset', 'DEEPSEEK_API_KEY']])
  assert.equal(fileStore.size, 0)

  await ctx.credentials.set('DEEPSEEK_API_KEY', 'memory-canary')
  assert.deepEqual(await ctx.credentials.resolve('DEEPSEEK_API_KEY'), {
    value: 'memory-canary',
    source: 'process-memory',
  })
  assert.deepEqual(await ctx.credentials.describe('DEEPSEEK_API_KEY'), {
    configured: true,
    source: 'process-memory',
    writable: true,
  })
  assert.deepEqual(fileOps, [['unset', 'DEEPSEEK_API_KEY']], 'memory set must not touch the file store')

  const route = routes.find((item) => item.path === '/rhobuilder/api')
  const catalog = await call(route, '/rhobuilder/api/studio/catalog')
  const catalogValue = JSON.parse(catalog.body)
  assert.equal(catalogValue.memoryCredentials, true)
  assert.equal(catalogValue.credentialStore, 'process memory only')
  assert.deepEqual(catalogValue.storedKeyRefs, ['DEEPSEEK_API_KEY'])
  assert.doesNotMatch(catalog.body, /memory-canary|legacy-canary/)

  const locked = await call(route, '/rhobuilder/api/studio/credentials/lock', { method: 'POST' })
  assert.equal(locked.status, 200)
  assert.deepEqual(JSON.parse(locked.body).cleared, ['DEEPSEEK_API_KEY'])
  assert.equal(await ctx.credentials.resolve('DEEPSEEK_API_KEY'), undefined)
  assert.ok(notified.includes('DEEPSEEK_API_KEY'))
})

test('memory credential mode fails closed without the DSH credentials service', () => {
  assert.throws(
    () => harness({ admit: () => ({}), memoryCredentials: true, providers: [] }),
    /credentials service/,
  )
})

test('static brand assets are served', async () => {
  const { routes } = harness()
  const favicon = routes.find((route) => route.path.endsWith('rhobuilder-favicon.svg'))
  const mark = routes.find((route) => route.path.endsWith('rhobuilder-mark.svg'))
  const wordmark = routes.find((route) => route.path.endsWith('rhobuilder-wordmark.svg'))
  assert.ok(favicon && mark && wordmark)
  assert.match(await (await wordmark.resource()).text(), /<svg/)
  const icon = await (await mark.resource()).text()
  for (const copy of ['../../../../theme/favicon.svg', '../../../../docs/src/rhobuilder-icon.svg']) {
    assert.equal(readFileSync(new URL(copy, import.meta.url), 'utf8'), icon, copy)
  }
  const body = await favicon.resource()
  assert.match(await body.text(), /<svg/)
  assert.equal(body.headers.get('content-type'), 'image/svg+xml')
})

test('the docs route redirects, serves the book and supports HEAD', async () => {
  const docs = mkdtempSync(join(tmpdir(), 'rhobuilder-docs-'))
  writeFileSync(join(docs, 'index.html'), '<!doctype html><title>Manual</title>')
  writeFileSync(join(docs, 'style.css'), 'body{color:#111}')
  mkdirSync(join(docs, 'nested'))
  writeFileSync(join(docs, 'nested', 'page.html'), '<!doctype html><title>Page</title>')
  const { routes } = harness({ admit: () => ({}), docsRoot: docs })
  const route = routes.find((item) => item.path === '/docs')
  assert.ok(route)
  const redirect = await call(route, '/docs')
  assert.equal(redirect.status, 302)
  assert.equal(redirect.headers.location, '/docs/')
  const index = await call(route, '/docs/')
  assert.equal(index.status, 200)
  assert.match(String(index.body), /Manual/)
  const css = await call(route, '/docs/style.css')
  assert.equal(css.status, 200)
  assert.equal(css.headers['content-type'], 'text/css; charset=utf-8')
  const nested = await call(route, '/docs/nested/page.html')
  assert.equal(nested.status, 200)
  assert.match(String(nested.body), /Page/)
  const head = await call(route, '/docs/', { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(head.body, '')
})

test('the docs route refuses traversal, symlink escapes and missing books', async () => {
  const docs = mkdtempSync(join(tmpdir(), 'rhobuilder-docs-'))
  writeFileSync(join(docs, 'index.html'), '<!doctype html><title>Manual</title>')
  const outside = mkdtempSync(join(tmpdir(), 'rhobuilder-secret-'))
  writeFileSync(join(outside, 'secret.txt'), 'nope')
  symlinkSync(join(outside, 'secret.txt'), join(docs, 'escape.txt'))
  const { routes } = harness({ admit: () => ({}), docsRoot: docs })
  const route = routes.find((item) => item.path === '/docs')
  const backslash = await call(route, '/docs/..%5Csecret')
  assert.equal(backslash.status, 403)
  const symlink = await call(route, '/docs/escape.txt')
  assert.equal(symlink.status, 403)
  const missing = await call(route, '/docs/nope.html')
  assert.equal(missing.status, 404)
  const empty = mkdtempSync(join(tmpdir(), 'rhobuilder-docs-empty-'))
  const emptyHarness = harness({ admit: () => ({}), docsRoot: empty })
  const emptyRoute = emptyHarness.routes.find((item) => item.path === '/docs')
  const unbuilt = await call(emptyRoute, '/docs/')
  assert.equal(unbuilt.status, 503)
  assert.match(unbuilt.body, /make docs/)
})

test('the docs route requires admission', async () => {
  const docs = mkdtempSync(join(tmpdir(), 'rhobuilder-docs-'))
  writeFileSync(join(docs, 'index.html'), '<!doctype html><title>Manual</title>')
  const { routes } = harness({ docsRoot: docs })
  const route = routes.find((item) => item.path === '/docs')
  const res = await call(route, '/docs/')
  assert.equal(res.status, 401)
  assert.match(res.body, /studio browser token/)
})

test('the API prefix requires admission and returns summary data', async () => {
  let admitted = false
  const { routes } = harness({
    admit: () => (admitted ? { peer: {} } : { rejection: 401 }),
  })
  const api = routes.find((route) => route.path === '/rhobuilder/api')
  assert.ok(api)

  const denied = await call(api, '/rhobuilder/api/summary')
  assert.equal(denied.status, 401)

  admitted = true
  const allowed = await call(api, '/rhobuilder/api/summary')
  assert.equal(allowed.status, 200)
  const value = JSON.parse(allowed.body)
  assert.equal(value.schema, 'rhobuilder.ui-summary/v1')
  assert.equal(value.safety.signing, 'cli-only')
  assert.ok(value.registry.primitives >= 1)
})

test('the health route reports public lifecycle facts and a JSON signed-out state', async () => {
  let admitted = false
  const { routes } = harness({
    admit: () => (admitted ? { peer: {} } : { rejection: 401 }),
    hosted: true,
    publicUrl: 'https://demo.example/',
    accountUrl: 'https://build.example/',
    idleMinutes: 30,
  })
  const api = routes.find((route) => route.path === '/rhobuilder/api')

  const denied = await call(api, '/rhobuilder/api/health')
  assert.equal(denied.status, 401)
  const signedOut = JSON.parse(denied.body)
  assert.equal(signedOut.ok, false)
  assert.equal(signedOut.signedIn, false)
  assert.equal(signedOut.code, 'signed-out')
  assert.equal(signedOut.hosted, true)
  assert.equal(signedOut.accountUrl, 'https://build.example/')
  assert.equal(signedOut.idleMinutes, 30)

  admitted = true
  const allowed = await call(api, '/rhobuilder/api/health')
  assert.equal(allowed.status, 200)
  const value = JSON.parse(allowed.body)
  assert.equal(value.schema, 'rhobuilder.studio-health/v1')
  assert.equal(value.ok, true)
  assert.equal(value.signedIn, true)
  assert.equal(value.publicUrl, 'https://demo.example/')
  assert.doesNotMatch(allowed.body, /dshHome|credentialStore|token|cookie/i)
})

test('the health route keeps the origin fence', async () => {
  const { routes } = harness({ admit: () => ({ rejection: 403 }) })
  const api = routes.find((route) => route.path === '/rhobuilder/api')
  const res = await call(api, '/rhobuilder/api/health')
  assert.equal(res.status, 403)
  const value = JSON.parse(res.body)
  assert.equal(value.code, 'untrusted-origin')
  assert.equal(value.accountUrl, undefined)
})

test('sign-out clears only the requesting dsh-auth cookies and redirects', async () => {
  const { routes } = harness({
    admit: () => ({ rejection: 401 }),
    hosted: true,
    publicUrl: 'https://demo.example/',
  })
  const api = routes.find((route) => route.path === '/rhobuilder/api')
  const res = await call(api, '/rhobuilder/api/session/sign-out', {
    method: 'POST',
    headers: { cookie: 'dsh-auth-abc=1; other=2' },
  })
  assert.equal(res.status, 303)
  assert.equal(res.headers.location, '/rhobuilder/signed-out')
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.equal(res.headers.vary, 'accept')
  const cookies = res.headers['set-cookie']
  assert.equal(cookies.length, 1)
  assert.match(cookies[0], /^dsh-auth-abc=;/)
  assert.match(cookies[0], /Max-Age=0/)
  assert.match(cookies[0], /HttpOnly/)
  assert.match(cookies[0], /SameSite=Strict/)
  assert.match(cookies[0], /Secure/)
  assert.doesNotMatch(cookies[0], /other/)

  const get = await call(api, '/rhobuilder/api/session/sign-out')
  assert.equal(get.status, 405)
})

test('sign-out answers JSON for an explicit JSON client and clears the cookie', async () => {
  const { routes } = harness({
    admit: () => ({ rejection: 401 }),
    hosted: true,
    publicUrl: 'https://demo.example/',
    accountUrl: 'https://build.example/',
    idleMinutes: 30,
  })
  const api = routes.find((route) => route.path === '/rhobuilder/api')
  const res = await call(api, '/rhobuilder/api/session/sign-out', {
    method: 'POST',
    headers: { accept: 'application/json', cookie: 'dsh-auth-abc=1; other=2' },
  })
  assert.equal(res.status, 200)
  assert.equal(res.headers.location, undefined)
  assert.equal(res.headers.vary, 'accept')
  assert.equal(res.headers['cache-control'], 'no-store')
  const cookies = res.headers['set-cookie']
  assert.equal(cookies.length, 1)
  assert.match(cookies[0], /^dsh-auth-abc=;/)
  assert.match(cookies[0], /Max-Age=0/)
  const value = JSON.parse(res.body)
  assert.equal(value.schema, 'rhobuilder.session/v1')
  assert.equal(value.ok, true)
  assert.equal(value.signedOut, true)
  assert.equal(value.accountUrl, 'https://build.example/')
  assert.equal(value.idleMinutes, 30)
  assert.doesNotMatch(res.body, /dsh-auth|token|cookie/i)

  const q0 = await call(api, '/rhobuilder/api/session/sign-out', {
    method: 'POST',
    headers: { accept: 'application/json;q=0' },
  })
  assert.equal(q0.status, 303)

  const wildcard = await call(api, '/rhobuilder/api/session/sign-out', {
    method: 'POST',
    headers: { accept: '*/*' },
  })
  assert.equal(wildcard.status, 303)
})

test('sign-out keeps a 403 origin fence and clears no cookie', async () => {
  const { routes } = harness({ admit: () => ({ rejection: 403 }) })
  const api = routes.find((route) => route.path === '/rhobuilder/api')
  const res = await call(api, '/rhobuilder/api/session/sign-out', {
    method: 'POST',
    headers: { accept: 'application/json', cookie: 'dsh-auth-abc=1' },
  })
  assert.equal(res.status, 403)
  assert.equal(res.headers['set-cookie'], undefined)
  assert.equal(JSON.parse(res.body).code, 'untrusted-origin')
})

test('the signed-out page renders without admission and links the hosted account', async () => {
  const { routes } = harness({
    admit: () => ({ rejection: 401 }),
    hosted: true,
    accountUrl: 'https://build.example/',
  })
  const route = routes.find((entry) => entry.path === '/rhobuilder/signed-out')
  assert.ok(route)
  const res = await call(route, '/rhobuilder/signed-out')
  assert.equal(res.status, 200)
  assert.match(res.body, /Signed out/)
  assert.match(res.body, /https:\/\/build\.example\//)
  assert.match(res.body, /Sign in again/)
  assert.doesNotMatch(res.body, /dsh-auth|token=|\.dsh|credential/i)

  const local = harness({ hosted: false })
  const localRoute = local.routes.find((entry) => entry.path === '/rhobuilder/signed-out')
  const localPage = await call(localRoute, '/rhobuilder/signed-out')
  assert.match(localPage.body, /run the rhobuilder launcher again/)
  assert.match(localPage.body, /Sign in again/)
  assert.match(localPage.body, /prefers-color-scheme:\s*dark/)
  assert.match(localPage.body, /--rb-paper/)
  assert.doesNotMatch(localPage.body, /build\.example/)

  const hostedNoAccount = harness({ hosted: true })
  const hostedRoute = hostedNoAccount.routes.find((entry) => entry.path === '/rhobuilder/signed-out')
  const hostedPage = await call(hostedRoute, '/rhobuilder/signed-out')
  assert.match(hostedPage.body, /Ask your studio administrator/)
  assert.doesNotMatch(hostedPage.body, /~\/\.rhobuilder\/url/)
  assert.doesNotMatch(hostedPage.body, /build\.example/)

  const unsafe = harness({ hosted: true, accountUrl: 'javascript:alert(1)' })
  const unsafeRoute = unsafe.routes.find((entry) => entry.path === '/rhobuilder/signed-out')
  const unsafePage = await call(unsafeRoute, '/rhobuilder/signed-out')
  assert.doesNotMatch(unsafePage.body, /javascript:/)

  const post = await call(route, '/rhobuilder/signed-out', { method: 'POST' })
  assert.equal(post.status, 405)
})

test('unknown API paths are 404 after admission', async () => {
  const { routes } = harness({ admit: () => ({ peer: {} }) })
  const api = routes.find((route) => route.path === '/rhobuilder/api')
  const result = await call(api, '/rhobuilder/api/nope')
  assert.equal(result.status, 404)
})

test('scaffold-plan refuses traversal before invoking the CLI', async () => {
  const { routes } = harness({ admit: () => ({ peer: {} }) })
  const api = routes.find((route) => route.path === '/rhobuilder/api')
  const result = await call(
    api,
    '/rhobuilder/api/scaffold-plan?design=../escape.json&template=headless',
  )
  assert.equal(result.status, 400)
})

test('the wallet route reports public state only', async () => {
  const { api } = designApi({
    wallet: { path: 'wallet.json', configured: true, address: '1111test' },
  })
  const res = await call(api, '/rhobuilder/api/wallet?network=testnet')
  assert.equal(res.status, 200)
  const value = JSON.parse(res.body)
  assert.equal(value.configured, true)
  assert.equal(value.locked, true)
  assert.equal(value.address, '')
  assert.ok(Array.isArray(value.networks))
  assert.doesNotMatch(res.body, /password|secret|keystore|ciphertext/i)
  const unlocked = await post(api, '/rhobuilder/api/wallet/unlock', {
    password: 'correct horse',
  })
  assert.equal(unlocked.status, 200)
  const after = await call(api, '/rhobuilder/api/wallet?network=testnet')
  assert.equal(JSON.parse(after.body).address, '1111test')
})

test('wallet create and lock keep the password out of the response', async () => {
  const { api } = designApi()
  const created = await post(api, '/rhobuilder/api/wallet/create', {
    password: 'correct horse',
  })
  assert.equal(created.status, 200)
  assert.equal(JSON.parse(created.body).address, '1111test')
  assert.doesNotMatch(created.body, /correct horse|password/i)
  const locked = await post(api, '/rhobuilder/api/wallet/lock', {})
  assert.equal(locked.status, 200)
  assert.equal(JSON.parse(locked.body).locked, true)
})

test('wallet import accepts a keystore but requires a longer new password for a raw key', async () => {
  const { api } = designApi()
  const shortKey = await post(api, '/rhobuilder/api/wallet/import', {
    password: 'short',
    privateKey: '11'.repeat(32),
  })
  assert.equal(shortKey.status, 400)
  const keystore = await post(api, '/rhobuilder/api/wallet/import', {
    password: 'short',
    keystore: { version: 3, crypto: {} },
  })
  assert.equal(keystore.status, 200)
  assert.doesNotMatch(keystore.body, /short/)
})

test('the gateway sign-in key is imported from the incoming handoff', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rhobuilder-wallet-handoff-'))
  const walletDir = join(workspace, '.ops', 'wallet')
  mkdirSync(walletDir, { recursive: true })
  const incomingPath = join(walletDir, 'incoming.json')
  writeFileSync(
    incomingPath,
    JSON.stringify({
      address: '1111test',
      keystore: { version: 3, crypto: { cipher: 'aes-128-ctr', kdf: 'scrypt' } },
    }),
  )
  process.env.RHOBUILDER_TENANT_ADDRESS = '1111test'
  process.env.RHOBUILDER_TENANT_NETWORK = 'testnet'
  process.env.RHOBUILDER_EXPLORE_URL = 'http://127.0.0.1:40403'
  try {
    const { api } = designApi({ workspace })
    await post(api, '/rhobuilder/api/wallet/lock', {})
    const before = await call(api, '/rhobuilder/api/wallet?network=testnet')
    const state = JSON.parse(before.body)
    assert.equal(state.incoming, true)
    assert.equal(state.tenant.address, '1111test')
    assert.equal(state.tenant.exploreUrl, 'http://127.0.0.1:40403')
    assert.doesNotMatch(before.body, /ciphertext|keystore/)
    const missing = await post(api, '/rhobuilder/api/wallet/import-incoming', {})
    assert.equal(missing.status, 400)
    const imported = await post(api, '/rhobuilder/api/wallet/import-incoming', {
      password: 'correct horse',
    })
    assert.equal(imported.status, 200)
    assert.equal(JSON.parse(imported.body).address, '1111test')
    assert.doesNotMatch(imported.body, /correct horse|keystore/)
    assert.equal(existsSync(incomingPath), false)
  } finally {
    delete process.env.RHOBUILDER_TENANT_ADDRESS
    delete process.env.RHOBUILDER_TENANT_NETWORK
    delete process.env.RHOBUILDER_EXPLORE_URL
  }
})

test('an incoming sign-in key for another address is refused', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rhobuilder-wallet-mismatch-'))
  const walletDir = join(workspace, '.ops', 'wallet')
  mkdirSync(walletDir, { recursive: true })
  writeFileSync(
    join(walletDir, 'incoming.json'),
    JSON.stringify({
      address: '1111other',
      keystore: { version: 3, crypto: { cipher: 'aes-128-ctr', kdf: 'scrypt' } },
    }),
  )
  process.env.RHOBUILDER_TENANT_ADDRESS = '1111test'
  try {
    const { api } = designApi({ workspace })
    await post(api, '/rhobuilder/api/wallet/lock', {})
    const res = await post(api, '/rhobuilder/api/wallet/import-incoming', {
      password: 'correct horse',
    })
    assert.equal(res.status, 409)
    assert.doesNotMatch(res.body, /correct horse/)
  } finally {
    delete process.env.RHOBUILDER_TENANT_ADDRESS
  }
})

test('wallet deploy requires a plan, a contained project and a supported network', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rhobuilder-wallet-'))
  mkdirSync(join(workspace, 'project'))
  const { api } = designApi({
    workspace,
    wallet: { path: 'wallet.json', configured: true, address: '1111test' },
  })
  const noPlan = await post(api, '/rhobuilder/api/wallet/deploy', {
    project: 'project',
    network: 'testnet',
    confirm: true,
  })
  assert.equal(noPlan.status, 409)
  const traversal = await post(api, '/rhobuilder/api/wallet/deploy-plan', {
    project: '../escape',
    network: 'testnet',
  })
  assert.equal(traversal.status, 400)
  const mainnet = await post(api, '/rhobuilder/api/wallet/deploy', {
    project: 'project',
    network: 'mainnet',
    confirm: true,
  })
  assert.equal(mainnet.status, 409)
})

const BOOKING = JSON.parse(
  readFileSync(new URL('../../../../fixtures/designs/booking.json', import.meta.url), 'utf8'),
)

function designApi(options = {}) {
  const workspace = options.workspace ?? mkdtempSync(join(tmpdir(), 'rhobuilder-ui-save-'))
  const command = options.command ?? fakeCli()
  const { routes } = harness({
    admit: () => ({ peer: {} }),
    workspace,
    ...options,
    command,
  })
  return { api: routes.find((route) => route.path === '/rhobuilder/api'), workspace, command }
}

function argvLog(command) {
  try {
    return readFileSync(join(dirname(command), 'argv.log'), 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
  } catch {
    return []
  }
}

function post(api, path, value) {
  return call(api, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof value === 'string' ? value : JSON.stringify(value),
  })
}

test('design validation is POST-only and requires admission', async () => {
  const denied = harness()
  const deniedApi = denied.routes.find((route) => route.path === '/rhobuilder/api')
  const unauthorized = await post(deniedApi, '/rhobuilder/api/design-validate', BOOKING)
  assert.equal(unauthorized.status, 401)

  const { api } = designApi()
  const wrongMethod = await call(api, '/rhobuilder/api/design-validate')
  assert.equal(wrongMethod.status, 405)
  assert.equal(wrongMethod.headers.allow, 'POST')
})

test('design validation returns a structured pass and refusal', async () => {
  const { api } = designApi()
  const passed = await post(api, '/rhobuilder/api/design-validate', BOOKING)
  assert.equal(passed.status, 200)
  const passValue = JSON.parse(passed.body)
  assert.equal(passValue.ok, true)
  assert.equal(passValue.writes, false)
  assert.equal(passValue.source, 'browser-draft')

  const refused = await post(api, '/rhobuilder/api/design-validate', {
    ...BOOKING,
    app: { ...BOOKING.app, slug: 'duplicate-escrow' },
  })
  assert.equal(refused.status, 200)
  const refusedValue = JSON.parse(refused.body)
  assert.equal(refusedValue.ok, false)
  assert.equal(refusedValue.reuse.conflicts.length, 1)
})

test('design validation rejects malformed and oversized bodies', async () => {
  const { api } = designApi()
  const malformed = await post(api, '/rhobuilder/api/design-validate', '{not json')
  assert.equal(malformed.status, 400)
  const oversized = await post(api, '/rhobuilder/api/design-validate', 'x'.repeat(70_000))
  assert.equal(oversized.status, 413)
})

test('design save writes a contained design.json and needs overwrite', async () => {
  const { api, workspace } = designApi()
  const first = await post(api, '/rhobuilder/api/design-save', { design: BOOKING })
  assert.equal(first.status, 200)
  const firstValue = JSON.parse(first.body)
  assert.equal(firstValue.ok, true)
  assert.equal(firstValue.path, 'designs/bookable-service.json')
  const target = join(workspace, 'designs', 'bookable-service.json')
  assert.ok(existsSync(target))
  assert.match(readFileSync(target, 'utf8'), /"schema": "rhobuilder.design\/v1"/)

  const second = await post(api, '/rhobuilder/api/design-save', { design: BOOKING })
  assert.equal(second.status, 409)
  assert.equal(JSON.parse(second.body).exists, true)

  const overwrite = await post(api, '/rhobuilder/api/design-save', {
    design: BOOKING,
    overwrite: true,
  })
  assert.equal(overwrite.status, 200)
  assert.equal(JSON.parse(overwrite.body).overwrite, true)

  const status = await call(api, '/rhobuilder/api/project-status')
  const value = JSON.parse(status.body)
  const saved = value.projects.find((row) => row.source === 'workspace')
  assert.ok(saved)
  assert.deepEqual(
    saved.badges.map((badge) => badge.label),
    ['Draft'],
  )
})

test('design save refuses path escapes and projects without a marker', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rhobuilder-ui-save-'))
  const outside = mkdtempSync(join(tmpdir(), 'rhobuilder-ui-outside-'))
  symlinkSync(outside, join(workspace, 'escape'))
  const { api } = designApi({ workspace })

  const traversal = await post(api, '/rhobuilder/api/design-save', {
    design: BOOKING,
    project: '../escape',
  })
  assert.equal(traversal.status, 400)

  const absolute = await post(api, '/rhobuilder/api/design-save', {
    design: BOOKING,
    project: outside,
  })
  assert.equal(absolute.status, 400)

  const symlinked = await post(api, '/rhobuilder/api/design-save', {
    design: BOOKING,
    project: 'escape',
  })
  assert.equal(symlinked.status, 400)

  const project = join(workspace, 'project')
  mkdirSync(project)
  const missingMarker = await post(api, '/rhobuilder/api/design-save', {
    design: BOOKING,
    project: 'project',
  })
  assert.equal(missingMarker.status, 400)

  const good = join(workspace, 'good')
  mkdirSync(good)
  writeFileSync(join(good, '.rhobuilder.json'), '{}')
  const saved = await post(api, '/rhobuilder/api/design-save', {
    design: BOOKING,
    project: 'good',
  })
  assert.equal(saved.status, 200)
  assert.equal(JSON.parse(saved.body).path, 'good/design.json')
  assert.ok(existsSync(join(good, 'design.json')))
})

test('project-status derives fixture badges without a browser path', async () => {
  const { api } = designApi()
  const result = await call(api, '/rhobuilder/api/project-status')
  assert.equal(result.status, 200)
  const value = JSON.parse(result.body)
  const booking = value.projects.find((row) => row.slug === 'bookable-service')
  assert.ok(booking)
  assert.ok(booking.badges.some((badge) => badge.label === 'Scaffold'))
  const refused = value.projects.find((row) => row.slug === 'duplicate-escrow')
  assert.ok(refused.badges.some((badge) => badge.label === 'Refused'))
})

test('preflight is testnet-only and returns blockers', async () => {
  const { api } = designApi()
  const wrong = await call(api, '/rhobuilder/api/preflight?network=devnet')
  assert.equal(wrong.status, 400)
  const result = await call(api, '/rhobuilder/api/preflight?network=testnet')
  assert.equal(result.status, 200)
  const value = JSON.parse(result.body)
  assert.equal(value.schema, 'rhobuilder.baseline-preflight/v1')
  assert.equal(value.ok, false)
  assert.equal(value.blockers[0].kind, 'missing-root')
})

test('a refused design is never written', async () => {
  const { api, workspace } = designApi()
  const refused = await post(api, '/rhobuilder/api/design-save', {
    design: { ...BOOKING, app: { ...BOOKING.app, slug: 'duplicate-escrow' } },
  })
  assert.equal(refused.status, 200)
  assert.equal(JSON.parse(refused.body).writes, false)
  assert.equal(existsSync(join(workspace, 'designs', 'duplicate-escrow.json')), false)
})


test('scaffold-plan accepts a contained saved design and refuses escapes', async () => {
  const { api, workspace } = designApi()
  mkdirSync(join(workspace, 'designs'), { recursive: true })
  writeFileSync(join(workspace, 'designs', 'my-app.json'), JSON.stringify(BOOKING), 'utf8')
  const accepted = await call(
    api,
    '/rhobuilder/api/scaffold-plan?designPath=designs/my-app.json&template=full',
  )
  assert.equal(accepted.status, 200)
  const value = JSON.parse(accepted.body)
  assert.equal(value.writes, false)
  assert.equal(value.design, 'designs/my-app.json')
  const escaped = await call(
    api,
    '/rhobuilder/api/scaffold-plan?designPath=../escape.json&template=full',
  )
  assert.equal(escaped.status, 400)
})

test('design-load serves a contained design and refuses escapes', async () => {
  const { api, workspace } = designApi()
  mkdirSync(join(workspace, 'designs'), { recursive: true })
  writeFileSync(join(workspace, 'designs', 'my-app.json'), JSON.stringify(BOOKING), 'utf8')
  const loaded = await call(api, '/rhobuilder/api/design-load?path=designs/my-app.json')
  assert.equal(loaded.status, 200)
  const value = JSON.parse(loaded.body)
  assert.equal(value.schema, 'rhobuilder.ui-design/v1')
  assert.equal(value.path, 'designs/my-app.json')
  assert.equal(value.design.app.slug, 'bookable-service')

  const traversal = await call(api, '/rhobuilder/api/design-load?path=../escape.json')
  assert.equal(traversal.status, 400)
  const absolute = await call(api, '/rhobuilder/api/design-load?path=/etc/passwd')
  assert.equal(absolute.status, 400)
  const missing = await call(api, '/rhobuilder/api/design-load?path=designs/nope.json')
  assert.equal(missing.status, 404)
})

test('wallet failures preserve the CLI remedy hint', async () => {
  const { api } = designApi()
  const failed = await post(api, '/rhobuilder/api/wallet/unlock', { password: 'hint-test' })
  assert.equal(failed.status, 401)
  const value = JSON.parse(failed.body)
  assert.equal(value.error, 'bad password')
  assert.equal(value.hint, 'Use the wallet password you chose.')
})

test('a saved design appears in project-status without the cache wait', async () => {
  const { api } = designApi()
  const before = await call(api, '/rhobuilder/api/project-status')
  assert.equal(before.status, 200)
  assert.equal(
    JSON.parse(before.body).projects.some((row) => row.source === 'workspace'),
    false,
  )
  const saved = await post(api, '/rhobuilder/api/design-save', { design: BOOKING })
  assert.equal(saved.status, 200)
  const after = await call(api, '/rhobuilder/api/project-status')
  assert.ok(JSON.parse(after.body).projects.some((row) => row.source === 'workspace'))
})

const REV_TEST_ADDRESS =
  '11112VYAt8rUGNRRZX3eJdgagaAhtWTK8Js7F7X5iqddMVqyDTtYau'

test('a read-only wallet connect derives the REV address without a password', async () => {
  const { api, command } = designApi()
  const ok = await post(api, '/rhobuilder/api/wallet/connect', {
    ethAddress: `0x${'11'.repeat(20)}`,
  })
  assert.equal(ok.status, 200)
  const value = JSON.parse(ok.body)
  assert.equal(value.readOnly, true)
  assert.equal(value.address, '1111derived')
  assert.doesNotMatch(ok.body, /password|private/i)
  assert.ok(
    argvLog(command).some((line) => line.includes('wallet address --eth')),
    'connect must call wallet address --eth',
  )
  const bad = await post(api, '/rhobuilder/api/wallet/connect', { ethAddress: '0x1234' })
  assert.equal(bad.status, 400)
  assert.equal(JSON.parse(bad.body).kind, 'InvalidAddress')
})

test('address balance and one-click faucet work without an unlocked wallet', async () => {
  const { api, command } = designApi()
  const balance = await call(
    api,
    `/rhobuilder/api/wallet/balance?network=testnet&address=${REV_TEST_ADDRESS}`,
  )
  assert.equal(balance.status, 200)
  const balanceValue = JSON.parse(balance.body)
  assert.equal(balanceValue.balanceDrops, 123)
  assert.equal(balanceValue.balanceRev, 0.00000123)
  const bad = await call(api, '/rhobuilder/api/wallet/balance?network=testnet&address=nope')
  assert.equal(bad.status, 400)
  const noConfirm = await post(api, '/rhobuilder/api/wallet/fund-address', {
    network: 'testnet',
    address: REV_TEST_ADDRESS,
  })
  assert.equal(noConfirm.status, 400)
  const funded = await post(api, '/rhobuilder/api/wallet/fund-address', {
    network: 'testnet',
    address: REV_TEST_ADDRESS,
    confirm: true,
  })
  assert.equal(funded.status, 200)
  const fundedValue = JSON.parse(funded.body)
  assert.equal(fundedValue.amount, 30000000)
  assert.equal(fundedValue.deployId, 'faucet-deploy')
  assert.doesNotMatch(funded.body, /password/)
  const argv = argvLog(command)
  assert.ok(
    argv.some((line) =>
      line.includes(`wallet balance --network testnet --address ${REV_TEST_ADDRESS}`),
    ),
    'balance must call wallet balance --address',
  )
  assert.ok(
    argv.some(
      (line) =>
        line.includes(`wallet fund --network testnet --address ${REV_TEST_ADDRESS}`) &&
        line.includes('--plan'),
    ),
    'fund-address must plan first',
  )
  assert.ok(
    argv.some(
      (line) =>
        line.includes(`wallet fund --network testnet --address ${REV_TEST_ADDRESS}`) &&
        line.includes('--execute') &&
        line.includes('--allow-live') &&
        line.includes('--confirm faucet-token'),
    ),
    'fund-address must execute with the plan confirmation token',
  )
})

test('keystore export needs an unlocked wallet and never enters general state', async () => {
  const { api, command } = designApi()
  const locked = await post(api, '/rhobuilder/api/wallet/export-keystore', {})
  assert.equal(locked.status, 409)
  const unlocked = await post(api, '/rhobuilder/api/wallet/unlock', {
    password: 'correct horse',
  })
  assert.equal(unlocked.status, 200)
  const exported = await post(api, '/rhobuilder/api/wallet/export-keystore', {})
  assert.equal(exported.status, 200)
  assert.equal(exported.headers['cache-control'], 'no-store')
  const value = JSON.parse(exported.body)
  assert.match(value.filename, /^rhobuilder-.*\.json$/)
  assert.equal(JSON.parse(value.document).version, 3)
  assert.doesNotMatch(exported.body, /correct horse/)
  assert.ok(
    argvLog(command).some(
      (line) =>
        line.includes('wallet export-keystore') && line.includes('--password-stdin'),
    ),
    'export must pass --password-stdin',
  )
  const state = await call(api, '/rhobuilder/api/wallet?network=testnet')
  assert.equal(state.status, 200)
  assert.doesNotMatch(state.body, /document|ciphertext|keystore/i)
})
