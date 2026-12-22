// Rhobuilder host half: brand the DSH index and expose dashboard data.
//
// The browser half is client.js. This file runs in Node as a DSH plugin row. It never
// signs, decrypts a wallet or reads a provider key; it shells to fixed CLI surfaces,
// serves local registry/evidence files behind DSH's browser-token fence, and may write one
// validated design.json under a contained path. The deploy-wallet password is held only in
// this process's memory and passed to the CLI on stdin.

import { execFile, spawn } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { runBridge } from '../plugin/bridge.js'
import {
  clearMemoryCredentials,
  installMemoryCredentials,
  memoryCredentialState,
} from '../plugin/credentials.js'
import { createWalletSession } from './wallet-session.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../../..')
const TITLE = 'rhobuilder — rholo dApp studio'
const API = '/rhobuilder/api'
const execFileAsync = promisify(execFile)

export const name = 'rhobuilder-ui'
export const inject = ['webServer', 'connection', 'credentials']

let readinessCache = { at: 0, key: '', value: null }
let readinessInFlight = null
let summaryCache = { at: 0, value: null }
let projectStatusCache = { at: 0, key: '', value: null }
let preflightCache = { at: 0, value: null }
const networkCache = new Map()

function readAsset(name) {
  return readFileSync(join(HERE, 'assets', name), 'utf8')
}

function readJson(path, fallback = null) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return fallback
  }
}

function sanitize(value) {
  if (Array.isArray(value)) return value.map(sanitize)
  if (!value || typeof value !== 'object') return value
  const out = {}
  for (const [key, item] of Object.entries(value)) {
    if (/secret|private.?key|keystore|passphrase|password/i.test(key)) continue
    out[key] = sanitize(item)
  }
  return out
}

function bridgeConfig(config) {
  const command = config?.command || join(ROOT, 'target', 'release', 'rhobuilder')
  return {
    command,
    args: Array.isArray(config?.args) ? config.args : [],
    cwd: config?.cwd || ROOT,
    timeoutMs: 20_000,
    maxOutputBytes: 1_000_000,
    registry: config?.registry || join(ROOT, 'registry'),
  }
}

// ---------------------------------------------------------------------------------------
// local deploy wallet
//
// The CLI owns the encrypted wallet and the deploy gate. This process only keeps the
// password in memory for the current session; it never writes, logs or returns it, and it
// never decrypts the key itself.

const walletSession = createWalletSession()
const walletPlans = new Map()
const WALLET_PLAN_TTL = 10 * 60 * 1000

function walletPath(config) {
  return config?.wallet?.pathAbsolute || join(workspaceRoot(config), '.ops', 'wallet', 'wallet.json')
}

function walletIncomingPath(config) {
  return join(dirname(walletPath(config)), 'incoming.json')
}

function walletTenant() {
  return {
    address: process.env.RHOBUILDER_TENANT_ADDRESS || '',
    network: process.env.RHOBUILDER_TENANT_NETWORK || '',
    exploreUrl: process.env.RHOBUILDER_EXPLORE_URL || '',
  }
}

function rememberWallet(password, address, options = {}) {
  return walletSession.remember(password, address, options)
}

function walletConfig(config) {
  const bridge = bridgeConfig(config)
  return {
    command: bridge.command,
    args: bridge.args,
    registry: bridge.registry,
    cwd: workspaceRoot(config),
  }
}

function runWalletProcess(command, argv, { cwd, input, timeoutMs }) {
  return new Promise((resolveProcess) => {
    const child = spawn(command, argv, {
      cwd,
      env: process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      resolveProcess({ code: 1, stdout, stderr, error: error.message, timedOut })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolveProcess({ code, stdout, stderr, error: '', timedOut })
    })
    child.stdin.on('error', () => {
      // The CLI may exit before reading; the close/error handler reports the real reason.
    })
    // The password/key goes only over stdin, never argv or the environment.
    child.stdin.end(input === undefined ? '' : input)
  })
}

async function runWalletCli(config, args, { input, timeoutMs = 60_000 } = {}) {
  const wallet = walletConfig(config)
  const argv = [
    ...(wallet.args || []),
    '--json',
    '--registry',
    wallet.registry,
    ...args,
  ]
  const result = await runWalletProcess(wallet.command, argv, {
    cwd: wallet.cwd,
    input,
    timeoutMs,
  })
  const stdout = typeof result.stdout === 'string' ? result.stdout.trim() : ''
  if (stdout.startsWith('{')) {
    try {
      return JSON.parse(stdout)
    } catch {
      // Fall through to the transport error.
    }
  }
  return {
    schema: 'rhobuilder.wallet-error/v1',
    ok: false,
    error: {
      type: 'Wallet',
      message: result.timedOut
        ? 'wallet command timed out'
        : result.error || 'wallet command did not return JSON',
    },
  }
}

function walletNetworks(config) {
  const registry = config?.registry || join(ROOT, 'registry')
  const out = []
  for (const name of ['devnet', 'testnet', 'mainnet']) {
    const profile = readJson(join(registry, 'networks', `${name}.json`), null)
    if (!profile || typeof profile !== 'object') continue
    out.push({
      name,
      status: typeof profile.status === 'string' ? profile.status : 'unknown',
      deploy: typeof profile.deploy === 'string' ? profile.deploy : 'refused',
      reason: typeof profile.refuseReason === 'string' ? profile.refuseReason : '',
      faucet: Boolean(profile.faucet),
    })
  }
  return out
}

function containedProject(config, requested) {
  const workspace = workspaceRoot(config)
  if (typeof requested !== 'string' || requested.length === 0) {
    throw Object.assign(new Error('a project path is required'), { status: 400 })
  }
  const candidate = resolve(workspace, requested)
  if (!within(workspace, candidate)) {
    throw Object.assign(new Error('project must stay inside the workspace'), { status: 400 })
  }
  let real
  try {
    real = realpathSync(candidate)
  } catch {
    throw Object.assign(new Error('project does not exist'), { status: 404 })
  }
  if (!within(realpathSync(workspace), real) || !statSync(real).isDirectory()) {
    throw Object.assign(new Error('project must stay inside the workspace'), { status: 400 })
  }
  return real
}

function walletFailure(res, value) {
  const message =
    typeof value?.error?.message === 'string' ? value.error.message : 'wallet command failed'
  const kind = typeof value?.error?.type === 'string' ? value.error.type : 'Wallet'
  const hint = typeof value?.error?.hint === 'string' ? value.error.hint : ''
  const status =
    kind === 'WrongPassword'
      ? 401
      : kind === 'WalletExists' || kind === 'LiveExecutionGated'
        ? 409
        : kind === 'RateLimited'
          ? 429
          : kind === 'FundingTimeout'
            ? 504
            : 400
  const retryAfter = kind === 'RateLimited' ? 60 : undefined
  sendJson(res, status, {
    ok: false,
    error: message,
    kind,
    ...(hint ? { hint } : {}),
    ...(retryAfter ? { retryAfter } : {}),
  })
}

const ETH_ADDRESS_INPUT = /^(?:0x)?[0-9a-fA-F]{40}$/
const REV_ADDRESS_INPUT = /^1111[1-9A-HJ-NP-Za-km-z]{20,80}$/
// One faucet request per network + address at a time. The node faucet also
// rate-limits; this only stops a double click from spawning two requests.
const walletFaucetInFlight = new Set()

function walletConnect(config, ethAddress) {
  return runWalletCli(config, ['wallet', 'address', '--eth', ethAddress])
}

function walletBalanceByAddress(config, network, address) {
  return runWalletCli(config, [
    'wallet',
    'balance',
    '--network',
    network,
    '--address',
    address,
  ])
}

async function walletFundByAddress(config, network, address) {
  const base = ['wallet', 'fund', '--network', network, '--address', address]
  const planned = await runWalletCli(config, [...base, '--plan'])
  if (!planned.ok) return planned
  const executeArgs = [...base, '--execute']
  if (network !== 'devnet') {
    executeArgs.push('--allow-live', '--confirm', String(planned.confirmation || ''))
  }
  return runWalletCli(config, executeArgs)
}

function walletExportKeystore(config, lease) {
  return runWalletCli(
    config,
    [
      'wallet',
      'export-keystore',
      '--out',
      walletPath(config),
      '--password-stdin',
    ],
    { input: lease.password },
  )
}

function walletPublic(config) {
  const state = walletSession.snapshot()
  const configured = state.configured || Boolean(config?.wallet?.configured)
  // The address is public only after a password-verified unlock; the file's sidecar is
  // not authenticated, so a locked wallet must not advertise it.
  const address = state.unlocked ? state.address || config?.wallet?.address || '' : ''
  return {
    path: config?.wallet?.path || '',
    configured,
    ...(configured && address ? { address } : {}),
  }
}

// ---------------------------------------------------------------------------------------
// studio catalog, per-session skills and token-scoped presets

const STUDIO_TOKEN = /^[a-z0-9][a-z0-9-]{0,63}$/
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const PROCEDURE_SKILL = 'rhobuilder-build'
const sessionPresets = new Map()

function studioBase(config) {
  return config?.workspace || ROOT
}

function studioSessionsRoot(config) {
  return join(studioBase(config), '.dsh', 'studio', 'sessions')
}

function studioPreferencesPath(config) {
  return join(studioBase(config), '.dsh', 'studio', 'preferences.json')
}

function readPreferences(config) {
  const value = readJson(studioPreferencesPath(config), {})
  const lastMode = typeof value?.lastMode === 'string' ? value.lastMode : ''
  const known = config?.modes && typeof config.modes === 'object' ? config.modes : {}
  return { lastMode: Object.hasOwn(known, lastMode) ? lastMode : '' }
}

function writePreferences(config, mode) {
  const known = config?.modes && typeof config.modes === 'object' ? config.modes : {}
  if (!Object.hasOwn(known, mode)) return false
  const path = studioPreferencesPath(config)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(
    path,
    `${JSON.stringify({ schema: 'rhobuilder.studio-preferences/v1', lastMode: mode }, null, 2)}\n`,
    'utf8',
  )
  return true
}

function publicModes(config) {
  const rows = config?.modes && typeof config.modes === 'object' ? config.modes : {}
  const out = {}
  for (const [slug, meta] of Object.entries(rows)) {
    if (!meta || typeof meta !== 'object') continue
    const { instructions: _instructions, ...rest } = meta
    out[slug] = rest
  }
  return out
}

function mergeModes(config, report) {
  const base = publicModes(config)
  if (Object.keys(base).length === 0) return {}
  const live = report?.modes && typeof report.modes === 'object' ? report.modes : {}
  for (const [slug, state] of Object.entries(live)) {
    base[slug] = { ...(base[slug] || {}), ...state }
  }
  return base
}

function resolveWorkMode(config, requested, modes) {
  const known = modes && typeof modes === 'object' ? modes : publicModes(config)
  const slug = String(requested || '').trim() || 'vibe'
  if (Object.keys(known).length === 0) {
    return {
      ok: true,
      mode: slug,
      requestedMode: slug,
      downgraded: false,
      missing: [],
      hint: '',
      meta: {},
    }
  }
  const meta = known[slug]
  if (!meta) {
    return {
      ok: false,
      code: 400,
      error: `unknown work mode: ${slug}`,
      requestedMode: slug,
      missing: [],
      hint: '',
    }
  }
  // Every configured mode is selectable. Missing runtime tools are warnings that make
  // dependent checks report not_run; they never block or silently change the mode.
  const warnings = Array.isArray(meta.warnings) ? meta.warnings : []
  const missing = Array.isArray(meta.missing) ? meta.missing : []
  return {
    ok: true,
    mode: slug,
    requestedMode: slug,
    downgraded: false,
    selectable: true,
    degraded:
      meta.degraded === true || meta.ready === false || warnings.length > 0 || missing.length > 0,
    warnings,
    missing,
    hint: String(meta.hint || ''),
    modeNotice:
      meta.modeNotice ||
      (missing.length > 0
        ? `${meta.label || slug} selected with warnings: ${missing.join(', ')}.`
        : ''),
    meta,
  }
}

function modeSkillText(mode, text) {
  const label = mode || 'unknown'
  return [
    '---',
    'name: rhobuilder-mode',
    `description: This session runs in ${label} mode; follow its demo, verification and deploy rules.`,
    '---',
    '',
    `# Mode: ${label}`,
    '',
    String(text || '').trim(),
    '',
  ].join('\n')
}

function writeModeSkill(root, mode, text) {
  if (!root || !text) return
  const directory = join(root, 'rhobuilder-mode')
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'SKILL.md'), modeSkillText(mode, text), 'utf8')
}

function studioService(ctx, name) {
  try {
    if (ctx && typeof ctx.get === 'function') return ctx.get(name)
    return ctx?.[name]
  } catch {
    return undefined
  }
}

function studioCapabilities(ctx, config) {
  return {
    agentPresets: Boolean(studioService(ctx, 'agentPresets')?.register),
    sessions: Boolean(studioService(ctx, 'sessions')?.binding),
    skills: true,
    modes: true,
    docs: true,
    mcp: Boolean(config?.mcp),
  }
}

function studioCatalog(ctx, config) {
  const memory = memoryCredentialState()
  const memoryStore = memory.enabled === true
  return {
    schema: 'rhobuilder.studio-catalog/v1',
    workspace: config?.workspace || ROOT,
    providers: Array.isArray(config?.providers) ? config.providers : [],
    skills: Array.isArray(config?.skills) ? config.skills : [],
    skillProfiles: config?.skillProfiles || {},
    skillPacks: config?.skillProfiles || {},
    families: config?.families || {},
    modes: publicModes(config),
    defaults: config?.defaults || {},
    lastMode: readPreferences(config).lastMode,
    ...sessionInfo(config),
    wallet: walletPublic(config),
    ...(config?.tenant ? { tenant: config.tenant } : {}),
    dshHome: config?.dshHome || '',
    credentialStore: memoryStore
      ? 'process memory only'
      : config?.credentialStore || '',
    storedKeyRefs: memoryStore ? memory.configuredRefs : Array.isArray(config?.storedKeyRefs) ? config.storedKeyRefs : [],
    memoryCredentials: memoryStore,
    ...(memory.purgedRefs.length
      ? {
          legacyProviderKeysPurged: memory.purgedRefs,
          legacyProviderKeyNotice:
            'Legacy provider keys were removed from the DSH credential file; rotate them at the provider and re-enter the new key.',
        }
      : {}),
    ...(config?.legacyKeyHome ? { legacyKeyHome: config.legacyKeyHome } : {}),
    capabilities: studioCapabilities(ctx, config),
  }
}

function studioStatus(ctx, config) {
  return {
    schema: 'rhobuilder.studio-status/v1',
    ok: true,
    capabilities: studioCapabilities(ctx, config),
    dsh: {
      tested: '0.2.2-rc.5',
    },
  }
}

function catalogNames(config) {
  return new Set(
    (Array.isArray(config?.skills) ? config.skills : [])
      .map((entry) => String(entry?.name ?? ''))
      .filter(Boolean),
  )
}

function validateSkills(config, names) {
  if (!Array.isArray(names)) throw Object.assign(new Error('skills must be an array'), { status: 400 })
  const known = catalogNames(config)
  const selected = [...new Set(names.map((name) => String(name)))]
  for (const name of selected) {
    if (name === PROCEDURE_SKILL) continue
    if (!SKILL_NAME.test(name) || !known.has(name)) {
      throw Object.assign(new Error(`skill is not in the catalog: ${name}`), { status: 400 })
    }
  }
  return selected
}

function studioDirectory(config, segments, label) {
  let current
  try {
    current = realpathSync(studioBase(config))
  } catch {
    throw Object.assign(new Error(`${label} base directory does not exist`), { status: 400 })
  }
  for (const segment of segments) {
    const next = join(current, segment)
    let stat
    try {
      stat = lstatSync(next)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      mkdirSync(next, { mode: 0o700 })
      stat = lstatSync(next)
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw Object.assign(new Error(`${label} escapes the studio directory`), { status: 400 })
    }
    const real = realpathSync(next)
    if (!within(current, real) || real === current) {
      throw Object.assign(new Error(`${label} escapes the studio directory`), { status: 400 })
    }
    current = real
  }
  return current
}

function containedSkillRoot(token, config) {
  if (!STUDIO_TOKEN.test(token)) {
    throw Object.assign(new Error('invalid studio token'), { status: 400 })
  }
  return studioDirectory(config, ['.dsh', 'studio', 'sessions', token, 'skills'], 'skill root')
}

function containedSharedSkillRoot(config) {
  return studioDirectory(config, ['.dsh', 'skills'], 'shared skill root')
}

async function exportSkillsInto(root, names, config) {
  const selected = validateSkills(config, names)
  mkdirSync(root, { recursive: true })
  if (selected.length === 0) {
    for (const child of readdirSync(root)) {
      rmSync(join(root, child), { recursive: true, force: true })
    }
    return { root, skills: [] }
  }
  const requested = selected.includes(PROCEDURE_SKILL)
    ? selected
    : [...selected, PROCEDURE_SKILL]
  const python = process.env.RHOBUILDER_PYTHON || 'python3'
  const args = [
    join(ROOT, 'tools', 'export_skills.py'),
    '--target',
    'dsh',
    '--out',
    root,
    '--prune',
    '--json',
  ]
  for (const name of requested) args.push('--name', name)
  const { stdout } = await execFileAsync(python, args, {
    cwd: ROOT,
    timeout: 30_000,
    maxBuffer: 1_000_000,
    env: process.env,
  })
  let report = null
  try {
    report = JSON.parse(stdout)
  } catch {
    report = null
  }
  return { root, skills: requested, report }
}

async function materializeSkills(token, names, config) {
  const root = containedSkillRoot(token, config)
  return exportSkillsInto(root, names, config)
}

function cloneSessionPresets(config, family, token, skillRoot, modeText = '') {
  const meta = config?.families?.[family]
  if (!meta || !Array.isArray(meta.presets) || meta.presets.length === 0) {
    throw Object.assign(new Error(`unknown agent family: ${family}`), { status: 400 })
  }
  const idMap = new Map(
    meta.presets.map((row) => [row.config.id, `${row.config.id}-${token}`]),
  )
  const definitions = []
  for (const row of meta.presets) {
    const oldId = row.config.id
    const newId = idMap.get(oldId)
    const plugins = JSON.parse(JSON.stringify(row.config.plugins ?? []))
    for (const plugin of plugins) {
      if (plugin.id === 'persona' && plugin.config && modeText) {
        plugin.config.suffix = [plugin.config.suffix, modeText].filter(Boolean).join('\n\n')
      }
      if (plugin.id === 'skill-filesystem' && plugin.config) {
        plugin.config.customSkillDirs = [skillRoot]
        plugin.config.includeDefaultRoots = false
        plugin.config.watch = true
      }
      if (plugin.id === 'tool-subagent' && Array.isArray(plugin.config?.allowedAgentPresets)) {
        plugin.config.allowedAgentPresets = plugin.config.allowedAgentPresets.map(
          (id) => idMap.get(id) || id,
        )
      }
    }
    definitions.push({
      id: newId,
      name: `${meta.label} (${token})`,
      order: Number(row.config.order ?? 0),
      plugins,
    })
  }
  return {
    definitions,
    rootId: idMap.get(meta.presets[0].config.id),
    baseRootId: meta.presets[0].config.id,
  }
}

async function registerSessionPresets(ctx, config, family, token, skillRoot, modeText = '') {
  const registry = studioService(ctx, 'agentPresets')
  const { definitions, rootId, baseRootId } = cloneSessionPresets(
    config,
    family,
    token,
    skillRoot,
    modeText,
  )
  if (!registry || typeof registry.register !== 'function') {
    // The launcher mounted the base family preset; use it with the shared skill root.
    return { fallback: true, agentPreset: baseRootId, definitions, disposers: [] }
  }
  const disposers = []
  try {
    // Children first so the root's allowedAgentPresets resolve at activation.
    for (const definition of [...definitions].reverse()) {
      const dispose = await registry.register(definition)
      if (typeof dispose === 'function') disposers.push(dispose)
    }
  } catch (error) {
    for (const dispose of disposers) {
      try {
        await dispose()
      } catch {
        // The registry may already have dropped the definition.
      }
    }
    throw error
  }
  return { fallback: false, agentPreset: rootId, definitions, disposers }
}

async function cleanupSessionPreset(token) {
  const entry = sessionPresets.get(token)
  if (!entry) return false
  for (const dispose of entry.disposers ?? []) {
    try {
      await dispose()
    } catch {
      // A disposed preset is already gone.
    }
  }
  if (entry.skillRoot && entry.fallback !== true) {
    try {
      rmSync(entry.skillRoot, { recursive: true, force: true })
    } catch {
      // The root may already be removed.
    }
  }
  sessionPresets.delete(token)
  return true
}

async function readJsonBody(req, res, sendJson) {
  if (!isJson(req)) {
    sendJson(res, 400, { ok: false, error: 'content-type must be application/json' })
    return null
  }
  let raw
  try {
    raw = await readBody(req)
  } catch (error) {
    sendJson(res, error?.status || 400, { ok: false, error: String(error?.message ?? error) })
    return null
  }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      sendJson(res, 400, { ok: false, error: 'body must be a JSON object' })
      return null
    }
    return parsed
  } catch {
    sendJson(res, 400, { ok: false, error: 'body is not valid JSON' })
    return null
  }
}

async function readiness(force = false, config = null) {
  if (config?.readiness && typeof config.readiness === 'object') return config.readiness
  const lastMode = readPreferences(config).lastMode
  const key = lastMode || ''
  if (!force && Date.now() - readinessCache.at < 20_000 && readinessCache.key === key) {
    return readinessCache.value
  }
  if (readinessInFlight && readinessInFlight.key === key) return readinessInFlight.promise
  const promise = (async () => {
    const script = join(ROOT, 'tools', 'launch_dsh.py')
    let value
    if (!existsSync(script)) {
      value = {
        schema: 'rhobuilder.dsh-check/v1',
        ok: false,
        status: 'not_run',
        checks: [],
        note: 'tools/launch_dsh.py is missing from this installation',
      }
    } else {
      const python = process.env.RHOBUILDER_PYTHON || 'python3'
      const args = [script, '--check', '--json']
      if (lastMode) args.push('--work-mode', lastMode)
      if (config?.hosted) {
        const home = config.dshHomePath || process.env.DSH_HOME
        if (home) {
          args.push('--hosted', '--dsh-home', home, '--workspace', config.workspace || ROOT)
        }
      }
      try {
        const { stdout } = await execFileAsync(
          python,
          args,
          { cwd: ROOT, timeout: 45_000, maxBuffer: 1_000_000, env: process.env },
        )
        value = JSON.parse(stdout)
      } catch (error) {
        const stdout = typeof error?.stdout === 'string' ? error.stdout.trim() : ''
        if (stdout.startsWith('{')) {
          try {
            value = JSON.parse(stdout)
          } catch {
            value = null
          }
        }
        if (!value) {
          value = {
            schema: 'rhobuilder.dsh-check/v1',
            ok: false,
            status: 'not_run',
            checks: [],
            note: error?.message || 'readiness check did not run',
          }
        }
      }
    }
    readinessCache = { at: Date.now(), key, value }
    return value
  })().finally(() => {
    if (readinessInFlight?.promise === promise) readinessInFlight = null
  })
  readinessInFlight = { key, promise }
  return promise
}

function summary() {
  if (Date.now() - summaryCache.at < 5_000) return summaryCache.value
  const registry = readJson(join(ROOT, 'registry', 'primitives.json'), {})
  const networks = {}
  for (const network of ['devnet', 'testnet', 'mainnet']) {
    const profile = readJson(join(ROOT, 'registry', 'networks', `${network}.json`), {})
    networks[network] = {
      status: profile.status,
      deploy: profile.deploy,
      networkId: profile.networkId,
      shardId: profile.shardId,
      endpoint: profile.endpoint,
      roots: profile.roots ?? {},
      observed: profile.observed ?? null,
    }
  }
  const evidence = []
  const evidenceDir = join(ROOT, 'docs', 'src', 'evidence')
  if (existsSync(evidenceDir)) {
    for (const file of readdirSync(evidenceDir)
      .filter((name) => name.endsWith('.json') && !name.includes('.template.'))
      .sort()) {
      const value = readJson(join(evidenceDir, file), null)
      if (value) evidence.push({ file, value: sanitize(value) })
    }
  }
  const value = {
    schema: 'rhobuilder.ui-summary/v1',
    version: '0.1.0',
    registry: {
      primitives: Array.isArray(registry.primitives) ? registry.primitives.length : 0,
      vertices: Array.isArray(registry.vertices) ? registry.vertices.length : 0,
      edges: Array.isArray(registry.edges) ? registry.edges.length : 0,
      pins: registry.pins ?? {},
    },
    networks,
    evidence,
    safety: {
      ui: 'design-save-only',
      signing: 'cli-only',
      mainnet: 'refused',
      testnet: 'gated',
    },
  }
  summaryCache = { at: Date.now(), value }
  return value
}

async function network(name, config) {
  const hit = networkCache.get(name)
  if (hit && Date.now() - hit.at < 15_000) return hit.value
  const profile = readJson(join(ROOT, 'registry', 'networks', `${name}.json`), null)
  if (!profile) throw new Error(`unknown network ${name}`)
  let probe = null
  let error = null
  try {
    probe = await runBridge('chain', { action: 'probe', network: name }, bridgeConfig(config))
  } catch (exc) {
    error = { type: exc?.type ?? 'ProbeError', message: String(exc?.message ?? exc) }
  }
  const value = { schema: 'rhobuilder.ui-network/v1', network: name, profile, probe, error }
  networkCache.set(name, { at: Date.now(), value })
  return value
}

function examples() {
  const dir = join(ROOT, 'fixtures', 'designs')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((file) => {
      const value = readJson(join(dir, file), null)
      if (!value?.app) return null
      return {
        file,
        slug: value.app.slug,
        name: value.app.name,
        summary: value.app.summary,
        uniqueValue: value.uniqueValue,
        tags: (value.components ?? []).map((component) => ({
          id: component.id,
          tag: component.tag,
          primitive: component.primitive ?? null,
          leanStatus: component.leanStatus ?? null,
        })),
      }
    })
    .filter(Boolean)
}

function evidenceFor(slug) {
  const documents = summary().evidence ?? []
  return documents
    .map((item) => item.value)
    .find((value) => value?.app?.slug === slug || value?.app?.name === slug)
}

function badgesFor(example, report, { evidence = true, draft = false } = {}) {
  const badges = []
  if (report?.ok) {
    badges.push({
      label: draft ? 'Draft' : 'Scaffold',
      state: draft ? 'neutral' : 'ok',
      detail: draft
        ? 'validated design saved for continuity; no project files are implied'
        : 'design passes the reuse gate; project files may not exist yet',
    })
  } else if (report?.verdict || report?.validation || report?.reuse) {
    badges.push({ label: 'Refused', state: 'fail', detail: report?.error?.hint ?? 'the design or reuse gate refused this draft' })
  } else {
    badges.push({ label: 'Not checked', state: 'warn', detail: report?.error?.hint ?? 'the design gate did not run' })
  }
  const evidenceValue = evidence ? evidenceFor(example.slug) : null
  if (evidenceValue?.app?.verified === true || evidenceValue?.app?.status === 'verified') {
    badges.push({ label: 'Implemented', state: 'ok', detail: 'app root recorded as verified' })
  }
  const suites = evidenceValue?.suites?.results
  if (Array.isArray(suites)) {
    const pass = suites.filter((suite) => suite?.status === 'pass').length
    const fail = suites.filter((suite) => suite?.status === 'fail').length
    const notRun = suites.filter((suite) => suite?.status === 'not_run').length
    badges.push({
      label: 'Tested',
      state: fail === 0 && notRun === 0 && pass > 0 ? 'pass' : fail > 0 ? 'fail' : 'not_run',
      detail: `${pass} pass, ${fail} fail, ${notRun} not run`,
    })
  } else if (evidenceValue?.checks?.make_unit_all?.startsWith('not_run')) {
    badges.push({ label: 'Not run', state: 'warn', detail: evidenceValue.checks.make_unit_all })
  }
  const owed = Array.isArray(report?.owed) ? report.owed : []
  if (owed.length > 0) {
    badges.push({ label: 'Owed', state: 'warn', detail: owed.join(', ') })
  }
  if (
    evidenceValue &&
    (example.tags ?? []).some((tag) => tag.leanStatus === 'proved-model')
  ) {
    badges.push({ label: 'Proved model', state: 'warn', detail: 'shallow Lean model; not a Rholang refinement' })
  }
  return badges
}

async function projectStatus(config) {
  const key = workspaceRoot(config)
  if (Date.now() - projectStatusCache.at < 30_000 && projectStatusCache.key === key) {
    return projectStatusCache.value
  }
  const rows = []
  for (const example of examples()) {
    let report
    try {
      report = await runBridge(
        'design',
        { action: 'validate', path: join(ROOT, 'fixtures', 'designs', example.file) },
        bridgeConfig(config),
        { acceptRefusal: true },
      )
    } catch (error) {
      report = { ok: false, error: { hint: String(error?.message ?? error) }, owed: [] }
    }
    rows.push({
      slug: example.slug,
      name: example.name,
      source: 'fixture',
      file: example.file,
      verdict: report?.verdict ?? (report?.ok ? 'pass' : 'refuse'),
      owed: Array.isArray(report?.owed) ? report.owed : [],
      badges: badgesFor(example, report),
    })
  }
  const designsDir = join(workspaceRoot(config), 'designs')
  if (existsSync(designsDir)) {
    for (const file of readdirSync(designsDir).filter((name) => name.endsWith('.json')).sort()) {
      const raw = readFileSync(join(designsDir, file), 'utf8')
      let report
      try {
        report = await runBridge(
          'design',
          { action: 'validate', stdin: true },
          bridgeConfig(config),
          { input: raw, acceptRefusal: true },
        )
      } catch (error) {
        report = { ok: false, error: { hint: String(error?.message ?? error) }, owed: [] }
      }
      let design = null
      try {
        design = JSON.parse(raw)
      } catch {
        // The report already carries the parse failure.
      }
      const example = {
        slug: design?.app?.slug ?? file.replace(/\.json$/, ''),
        name: design?.app?.name ?? file,
        tags: (design?.components ?? []).map((component) => ({
          id: component.id,
          tag: component.tag,
          leanStatus: component.leanStatus ?? null,
        })),
      }
      rows.push({
        slug: example.slug,
        name: example.name,
        source: 'workspace',
        file: `designs/${file}`,
        verdict: report?.verdict ?? (report?.ok ? 'pass' : 'refuse'),
        owed: Array.isArray(report?.owed) ? report.owed : [],
        badges: badgesFor(example, report, { evidence: false, draft: true }),
      })
    }
  }
  const value = { schema: 'rhobuilder.ui-project-status/v1', projects: rows }
  projectStatusCache = { at: Date.now(), key, value }
  return value
}

async function preflight(config) {
  if (Date.now() - preflightCache.at < 30_000) return preflightCache.value
  const value = await runBridge(
    'baseline',
    { action: 'preflight', network: 'testnet' },
    bridgeConfig(config),
    { acceptRefusal: true },
  )
  preflightCache = { at: Date.now(), value }
  return value
}

function sendJson(res, status, value, extraHeaders = {}) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
    ...extraHeaders,
  })
  res.end(body)
}

function sendJsonFor(req, res, status, value, extraHeaders = {}) {
  if (req.method === 'HEAD') {
    const body = JSON.stringify(value)
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(body),
      ...extraHeaders,
    })
    res.end()
    return
  }
  sendJson(res, status, value, extraHeaders)
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function publicHttpUrl(value) {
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

function sessionInfo(config) {
  const environment = ["local", "private-hosted", "public"].includes(
    config?.environment,
  )
    ? config.environment
    : config?.hosted
      ? "private-hosted"
      : "local"
  const info = {
    hosted: Boolean(config?.hosted),
    environment,
    signIn:
      config?.signIn || (environment === "public" ? "oauth" : "launch-link"),
  }
  if (config?.publicAccount) info.publicAccount = String(config.publicAccount)
  const publicUrl = publicHttpUrl(config?.publicUrl)
  if (publicUrl) info.publicUrl = publicUrl
  let accountUrl = publicHttpUrl(config?.accountUrl)
  if (!accountUrl && environment === "public" && publicUrl) {
    accountUrl = `${publicUrl.replace(/\/+$/, "")}/login`
  }
  if (accountUrl) info.accountUrl = accountUrl
  const idleMinutes = Number(config?.idleMinutes)
  if (Number.isInteger(idleMinutes) && idleMinutes > 0) info.idleMinutes = idleMinutes
  return info
}

function requestIsSecure(req, config) {
  if (req.socket?.encrypted === true) return true
  const proto = String(req.headers?.['x-forwarded-proto'] ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase()
  if (proto === 'https') return true
  return publicHttpUrl(config?.publicUrl)?.startsWith('https:') === true
}

function authCookieNames(req) {
  const header = String(req.headers?.cookie ?? '')
  const names = new Set()
  for (const segment of header.split(';')) {
    const at = segment.indexOf('=')
    const name = (at === -1 ? segment : segment.slice(0, at)).trim()
    if (/^dsh-auth-[A-Za-z0-9_-]+$/.test(name)) names.add(name)
  }
  return [...names]
}

function signedOutPage(config) {
  const info = sessionInfo(config)
  const action =
    info.hosted && info.accountUrl
      ? `<p><a class="action" href="${escapeHtml(info.accountUrl)}">Sign in again</a></p>`
      : info.hosted
        ? '<p>Ask your studio administrator for the launch link, or open the studio link saved for this instance.</p>'
        : '<p>Open the sign-in link printed by the launcher. If you no longer have it, quit and run the rhobuilder launcher again. While the studio tab is still open, its <strong>Sign in again</strong> dialog accepts the same link.</p>'
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Signed out — rhobuilder</title><style>
:root{color-scheme:light dark;--rb-ink:#1f2328;--rb-paper:#fbfaf7;--rb-code:#f0ede6;--rb-line:#ddd8cc;--rb-muted:#5b6472;--rb-brand:#0f766e;--rb-on-brand:#ffffff}
@media (prefers-color-scheme:dark){:root{--rb-ink:#e8eaed;--rb-paper:#15171b;--rb-code:#23262c;--rb-line:#3a3f47;--rb-muted:#a7adb7;--rb-brand:#2aa198;--rb-on-brand:#08110f}}
body{font:16px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;max-width:620px;margin:10vh auto;padding:0 24px;color:var(--rb-ink);background:var(--rb-paper)}
h1{font-size:26px;margin:0 0 12px}
p{margin:10px 0}
code{font:13px ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--rb-code);padding:2px 5px;border-radius:5px}
.action{display:inline-block;margin-top:6px;padding:9px 14px;border-radius:999px;background:var(--rb-brand);color:var(--rb-on-brand);text-decoration:none;font-weight:600}
.note{margin-top:26px;padding-top:16px;border-top:1px solid var(--rb-line);color:var(--rb-muted);font-size:13px}
</style></head><body><h1>Signed out</h1><p>You're signed out of this studio in this browser.</p><p>Your chats, designs and wallet stay on this machine. Nothing was deleted.</p>${action}<p class="note">Signing out clears this browser's cookie only. Restarting the studio changes its sign-in link but does not sign out browsers that already hold a cookie; a cookie lasts until it expires (DSH default 30 days) or that browser signs out.</p></body></html>`
}

function signedOutHandler(req, res, config) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD', 'cache-control': 'no-store' })
    res.end()
    return
  }
  const page = signedOutPage(config)
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(page),
  })
  if (req.method === 'HEAD') {
    res.end()
  } else {
    res.end(page)
  }
}

function authRequiredPage(config) {
  const info = sessionInfo(config)
  let guidance
  let action = ''
  if (info.environment === 'public') {
    const target =
      info.accountUrl ||
      (info.publicUrl ? `${info.publicUrl.replace(/\/+$/, '')}/login` : '')
    if (target) {
      action = `<p><a class="action" href="${escapeHtml(target)}">Sign in</a></p>`
    }
    guidance =
      '<p>Use the studio sign-in page to continue. Each account has its own isolated studio and model-provider key.</p>'
  } else if (info.hosted) {
    if (info.accountUrl) {
      action = `<p><a class="action" href="${escapeHtml(info.accountUrl)}">Sign in again</a></p>`
    }
    guidance =
      '<p>This hosted studio requires its sign-in link. Open the launch-token URL supplied for this instance (it contains <code>?token=…</code>), or use <strong>Sign in again</strong> in an open studio tab.</p>'
  } else {
    guidance =
      '<p>Open the URL printed by the rhobuilder launcher, including its <code>?token=…</code> sign-in link. Use the same host and port the launcher printed (for example <code>127.0.0.1</code>, not <code>localhost</code>).</p>' +
      '<p>If you restarted the studio, the old link no longer works — use the new link from the latest launch output. A tab that already holds a valid session can use <strong>Sign in again</strong> with that link.</p>'
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in required — rhobuilder</title><style>
:root{color-scheme:light dark;--rb-ink:#1f2328;--rb-paper:#fbfaf7;--rb-code:#f0ede6;--rb-line:#ddd8cc;--rb-muted:#5b6472;--rb-brand:#0f766e;--rb-on-brand:#ffffff}
@media (prefers-color-scheme:dark){:root{--rb-ink:#e8eaed;--rb-paper:#15171b;--rb-code:#23262c;--rb-line:#3a3f47;--rb-muted:#a7adb7;--rb-brand:#2aa198;--rb-on-brand:#08110f}}
body{font:16px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;max-width:620px;margin:10vh auto;padding:0 24px;color:var(--rb-ink);background:var(--rb-paper)}
h1{font-size:26px;margin:0 0 12px}
p{margin:10px 0}
code{font:13px ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--rb-code);padding:2px 5px;border-radius:5px}
.action{display:inline-block;margin-top:6px;padding:9px 14px;border-radius:999px;background:var(--rb-brand);color:var(--rb-on-brand);text-decoration:none;font-weight:600}
.note{margin-top:26px;padding-top:16px;border-top:1px solid var(--rb-line);color:var(--rb-muted);font-size:13px}
</style></head><body><h1>Sign in required</h1><p>This browser does not have a valid studio session.</p>${guidance}${action}<p class="note">Why am I seeing this? The studio is protected by a sign-in link and session cookie. Opening the bare address, clearing cookies, using a different browser profile or hostname, or restarting the studio (which rotates the link) all lead here. Nothing was lost or changed.</p></body></html>`
}

// @state:SM-AUTH-003
export const ENTRY_PATHS = ['/', '/index.html']

// Entry pages are read-only top-level documents. DSH's API trust fence also rejects
// cross-site fetch metadata, which would turn a link from another site into a host-refusal
// 403. Keep the Host/authority check by presenting the request without those API-only
// headers; API routes still receive the unmodified request.
function entryTrustRequest(req) {
  const headers = req?.headers
  if (!headers || typeof headers !== 'object') return req
  const filtered = {}
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase()
    if (lower === 'sec-fetch-site' || lower === 'origin') continue
    filtered[name] = value
  }
  return { ...req, headers: filtered }
}

function hostRefusedResponse(req, res) {
  const body = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Open the studio at its configured address — rhobuilder</title></head><body><h1>Open the studio at its configured address</h1><p>This Host is not trusted by the studio. Use the address printed by the launcher or configured for this deployment; do not substitute a different hostname or forwarded Host header.</p></body></html>'
  res.writeHead(403, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(body),
  })
  if (req.method === 'HEAD') res.end()
  else res.end(body)
}

function entryUnavailableResponse(req, res, config, message) {
  const page = authRequiredPage(config).replace(
    '<h1>Sign in required</h1>',
    '<h1>Studio unavailable</h1>',
  ).replace(
    '<p>This browser does not have a valid studio session.</p>',
    `<p>${escapeHtml(message)}</p>`,
  )
  res.writeHead(500, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(page),
  })
  if (req.method === 'HEAD') res.end()
  else res.end(page)
}

function authRequiredResponse(req, res, config) {
  const page = authRequiredPage(config)
  res.writeHead(401, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(page),
  })
  if (req.method === 'HEAD') res.end()
  else res.end(page)
}

async function serveAuthenticatedEntry(req, res, ctx, config) {
  try {
    // readResource selects by pathname; `/` is shadowed by this entry route, so read the
    // frontend fallback's index through `/index.html`, which DSH maps to the same dist index.
    const request = new Request("http://studio.invalid/index.html", {
      method: req.method,
    })
    const response = await ctx.webServer.readResource(request, ctx.connection.browserPeer)
    if (response.status === 401) {
      authRequiredResponse(req, res, config)
      return
    }
    if (!response.ok) {
      entryUnavailableResponse(
        req,
        res,
        config,
        'The studio could not load its interface. Reload the page; if it persists, restart the studio.',
      )
      return
    }
    const headers = {}
    for (const [name, value] of response.headers.entries()) headers[name] = value
    res.writeHead(response.status, headers)
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    const body = Buffer.from(await response.arrayBuffer())
    res.end(body)
  } catch {
    entryUnavailableResponse(
      req,
      res,
      config,
      'The studio could not load its interface. Reload the page; if it persists, restart the studio.',
    )
  }
}

// @state:SM-AUTH-001
async function entryHandler(req, res, ctx, config) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD', 'cache-control': 'no-store' })
    res.end()
    return
  }
  let entryUrl
  try {
    entryUrl = new URL(req.url ?? '/', 'http://studio.invalid')
  } catch {
    entryUrl = new URL('/', 'http://studio.invalid')
  }
  if (
    typeof ctx.connection?.isTrusted === 'function' &&
    !ctx.connection.isTrusted(entryTrustRequest(req))
  ) {
    hostRefusedResponse(req, res)
    return
  }
  // A launch token is only exchanged by DSH on the canonical root. Keep bookmarks and
  // reverse-proxy rewrites from turning a valid link into a bare 401.
  if (entryUrl.pathname !== '/' && entryUrl.searchParams.has('token')) {
    res.writeHead(303, {
      location: `/?${entryUrl.searchParams.toString()}`,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    })
    res.end()
    return
  }
  if (
    typeof ctx.connection?.authorizeIndex !== 'function' ||
    typeof ctx.webServer?.readResource !== 'function'
  ) {
    authRequiredResponse(req, res, config)
    return
  }
  const captured = { status: 0, headers: {}, body: '' }
  const sink = {
    writeHead(status, headers) {
      captured.status = status
      captured.headers = headers || {}
      return this
    },
    setHeader(name, value) {
      captured.headers[name] = value
      return this
    },
    end(body) {
      if (body !== undefined) captured.body = String(body)
    },
    get headersSent() {
      return captured.status !== 0
    },
  }
  let allowed
  try {
    allowed = ctx.connection.authorizeIndex(req, sink)
  } catch {
    authRequiredResponse(req, res, config)
    return
  }
  if (!allowed) {
    const redirect =
      captured.status >= 300 &&
      captured.status < 400 &&
      typeof captured.headers.location === 'string' &&
      captured.headers.location.length > 0
    if (!redirect) {
      authRequiredResponse(req, res, config)
      return
    }
    res.writeHead(captured.status, captured.headers)
    res.end(req.method === 'HEAD' ? undefined : captured.body || '')
    return
  }
  await serveAuthenticatedEntry(req, res, ctx, config)
}

// @state:SM-AUTH-004
function admitRequest(ctx, req) {
  try {
    const admission = ctx.connection?.admit?.(req)
    if (admission && typeof admission === 'object') return admission
  } catch {
    // Fall through: a connection API failure is an authentication failure, not a hang.
  }
  return { rejection: 401 }
}

function healthHandler(req, res, ctx, config) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { ok: false, error: 'use GET' }, { allow: 'GET, HEAD' })
    return
  }
  const info = sessionInfo(config)
  let admission
  try {
    admission = ctx.connection.admit(req)
  } catch {
    admission = { rejection: 401 }
  }
  if ('rejection' in admission) {
    if (admission.rejection === 401) {
      sendJsonFor(req, res, 401, {
        schema: 'rhobuilder.studio-health/v1',
        ok: false,
        signedIn: false,
        code: 'signed-out',
        ...info,
      })
      return
    }
    sendJsonFor(req, res, admission.rejection, {
      schema: 'rhobuilder.studio-health/v1',
      ok: false,
      signedIn: false,
      code: 'untrusted-origin',
    })
    return
  }
  sendJsonFor(req, res, 200, {
    schema: 'rhobuilder.studio-health/v1',
    ok: true,
    signedIn: true,
    ...info,
  })
}

function acceptsJson(req) {
  const header = String(req.headers?.accept ?? '')
  for (const part of header.split(',')) {
    const [type, ...params] = part.trim().split(';')
    if (type.toLowerCase() !== 'application/json') continue
    let quality = 1
    for (const param of params) {
      const [key, value] = param.trim().split('=')
      if (key?.toLowerCase() === 'q') quality = Number(value)
    }
    if (Number.isFinite(quality) && quality > 0) return true
  }
  return false
}

function signOutHandler(req, res, ctx, config) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'use POST' }, { allow: 'POST' })
    return
  }
  if (typeof req.resume === 'function') req.resume()
  let admission
  try {
    admission = ctx.connection.admit(req)
  } catch {
    admission = { rejection: 401 }
  }
  if ('rejection' in admission && admission.rejection !== 401) {
    sendJson(res, admission.rejection, {
      schema: 'rhobuilder.session/v1',
      ok: false,
      code: 'untrusted-origin',
      error: 'origin refused',
    })
    return
  }
  const secure = requestIsSecure(req, config) ? '; Secure' : ''
  const cookies = authCookieNames(req).map(
    (name) =>
      `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Strict${secure}`,
  )
  const headers = {
    'cache-control': 'no-store',
    vary: 'accept',
    ...(cookies.length > 0 ? { 'set-cookie': cookies } : {}),
  }
  if (acceptsJson(req)) {
    sendJson(
      res,
      200,
      {
        schema: 'rhobuilder.session/v1',
        ok: true,
        signedOut: true,
        ...sessionInfo(config),
      },
      headers,
    )
    return
  }
  res.writeHead(303, { location: '/rhobuilder/signed-out', ...headers })
  res.end()
}

function workspaceRoot(config) {
  return resolve(config?.workspace || process.env.RHOBUILDER_WORKSPACE || ROOT)
}

function within(root, target) {
  const rel = relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function readBody(req, limit = 65_536) {
  return new Promise((resolveBody, reject) => {
    let declared = Number(req.headers?.['content-length'])
    if (Number.isFinite(declared) && declared > limit) {
      const error = new Error('request body is too large')
      error.status = 413
      reject(error)
      return
    }
    let size = 0
    let settled = false
    const chunks = []
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    req.on('data', (chunk) => {
      if (settled) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > limit) {
        const error = new Error('request body is too large')
        error.status = 413
        fail(error)
        req.destroy?.()
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      resolveBody(Buffer.concat(chunks).toString('utf8'))
    })
    req.on('error', fail)
  })
}

function isJson(req) {
  return String(req.headers?.['content-type'] ?? '')
    .toLowerCase()
    .startsWith('application/json')
}

async function validateDesignBody(body, config) {
  const report = await runBridge(
    'design',
    { action: 'validate', stdin: true },
    bridgeConfig(config),
    { input: body, acceptRefusal: true },
  )
  return { ...report, writes: false, source: 'browser-draft' }
}

function designTarget(body, config) {
  const workspace = workspaceRoot(config)
  const design = body?.design
  if (!design || typeof design !== 'object' || Array.isArray(design)) {
    const error = new Error('design must be a JSON object')
    error.status = 400
    throw error
  }
  const slug = design.app?.slug
  if (typeof slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    const error = new Error('design.app.slug must be a kebab-case slug')
    error.status = 400
    throw error
  }
  let path
  if (body.project !== undefined) {
    if (typeof body.project !== 'string' || body.project.trim() === '') {
      const error = new Error('project must be a relative path')
      error.status = 400
      throw error
    }
    const requested = body.project.trim()
    if (isAbsolute(requested) || requested.split(/[\\/]/).includes('..')) {
      const error = new Error('project must stay inside the workspace')
      error.status = 400
      throw error
    }
    const candidate = resolve(workspace, requested)
    if (!within(workspace, candidate)) {
      const error = new Error('project must stay inside the workspace')
      error.status = 400
      throw error
    }
    let project
    try {
      project = realpathSync(candidate)
    } catch {
      const error = new Error('project directory does not exist')
      error.status = 400
      throw error
    }
    if (!within(workspace, project) || !statSync(project).isDirectory()) {
      const error = new Error('project must stay inside the workspace')
      error.status = 400
      throw error
    }
    if (!existsSync(join(project, '.rhobuilder.json'))) {
      const error = new Error('project has no .rhobuilder.json marker')
      error.status = 400
      throw error
    }
    path = join(project, 'design.json')
  } else {
    const designs = join(workspace, 'designs')
    mkdirSync(designs, { recursive: true, mode: 0o755 })
    const realDesigns = realpathSync(designs)
    if (!within(workspace, realDesigns)) {
      const error = new Error('designs directory escapes the workspace')
      error.status = 400
      throw error
    }
    path = join(realDesigns, `${slug}.json`)
  }
  return { path, workspace }
}

function containedDesignPath(config, saved) {
  const workspace = workspaceRoot(config)
  if (typeof saved !== 'string' || saved.trim() === '') {
    const error = new Error('designPath is required')
    error.status = 400
    throw error
  }
  const requested = saved.trim()
  if (
    !requested.endsWith('.json') ||
    isAbsolute(requested) ||
    requested.split(/[\\/]/).includes('..')
  ) {
    const error = new Error('designPath must be a contained saved design')
    error.status = 400
    throw error
  }
  const candidate = resolve(workspace, requested)
  if (!within(workspace, candidate)) {
    const error = new Error('designPath must stay inside the workspace')
    error.status = 400
    throw error
  }
  let real
  try {
    real = realpathSync(candidate)
  } catch {
    const error = new Error('designPath does not exist')
    error.status = 404
    throw error
  }
  if (!within(realpathSync(workspace), real) || !statSync(real).isFile()) {
    const error = new Error('designPath must stay inside the workspace')
    error.status = 400
    throw error
  }
  return {
    path: real,
    relative: relative(workspace, real).split(sep).join('/'),
    workspace,
  }
}

function saveDesign(body, config) {
  const { path, workspace } = designTarget(body, config)
  const raw = `${JSON.stringify(body.design, null, 2)}\n`
  const overwrite = body.overwrite === true
  if (existsSync(path) && !overwrite) {
    const error = new Error('design.json already exists')
    error.status = 409
    error.exists = true
    error.path = relative(workspace, path).split(sep).join('/')
    throw error
  }
  const temporary = join(
    dirname(path),
    `.design-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
  )
  try {
    writeFileSync(temporary, raw, { mode: 0o644 })
    renameSync(temporary, path)
  } catch (error) {
    try {
      unlinkSync(temporary)
    } catch {
      // The temporary file may not exist.
    }
    throw error
  }
  // A new saved draft must appear in Project status without waiting for the 30 s cache.
  projectStatusCache = { at: 0, key: '', value: null }
  return {
    schema: 'rhobuilder.design-save/v1',
    ok: true,
    path: relative(workspace, path).split(sep).join('/'),
    bytes: Buffer.byteLength(raw),
    overwrite,
    writes: true,
  }
}

async function apiHandler(req, res, ctx, config) {
  let target
  try {
    target = new URL(req.url ?? '/', 'http://127.0.0.1')
  } catch {
    sendJson(res, 400, { ok: false, error: 'bad request path' })
    return
  }
  const path = target.pathname.slice(API.length) || '/'
  const method = req.method || 'GET'
  if (path === '/health') {
    healthHandler(req, res, ctx, config)
    return
  }
  if (path === '/session/sign-out') {
    signOutHandler(req, res, ctx, config)
    return
  }
  const admission = admitRequest(ctx, req)
  if ('rejection' in admission) {
    const status = admission.rejection === 403 ? 403 : 401
    sendJson(res, status, {
      schema: 'rhobuilder.session/v1',
      ok: false,
      code: status === 403 ? 'untrusted-origin' : 'signed-out',
      error:
        status === 403
          ? 'This browser was refused by the studio; open it at its configured address.'
          : 'Signed out; use the studio sign-in link to continue.',
    })
    return
  }
  const postRoutes = new Set([
    '/design-validate',
    '/design-save',
    '/studio/preset',
    '/studio/skills',
    '/studio/bind',
    '/studio/devnet',
    '/studio/credentials/lock',
    '/wallet/create',
    '/wallet/import',
    '/wallet/import-incoming',
    '/wallet/unlock',
    '/wallet/lock',
    '/wallet/fund',
    '/wallet/connect',
    '/wallet/fund-address',
    '/wallet/export-keystore',
    '/wallet/deploy-plan',
    '/wallet/deploy',
  ])
  if (path === '/studio/preset' && method === 'DELETE') {
    const token = target.searchParams.get('token') || ''
    if (!STUDIO_TOKEN.test(token)) {
      sendJson(res, 400, { ok: false, error: 'invalid studio token' })
      return
    }
    try {
      const removed = await cleanupSessionPreset(token)
      sendJson(res, removed ? 200 : 404, {
        schema: 'rhobuilder.studio-preset/v1',
        ok: removed,
        token,
        removed,
      })
    } catch (error) {
      sendJson(res, 500, { ok: false, error: String(error?.message ?? error) })
    }
    return
  }
  if (postRoutes.has(path) && method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'use POST' }, { allow: 'POST' })
    return
  }
  if (!postRoutes.has(path) && method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'use GET' }, { allow: 'GET' })
    return
  }
  try {
    if (path === '/studio/credentials/lock') {
      const cleared = clearMemoryCredentials()
      sendJson(res, 200, {
        schema: 'rhobuilder.studio-credentials/v1',
        ok: true,
        cleared,
        locked: true,
      })
      return
    }
    if (path === '/wallet') {
      const network = target.searchParams.get('network') || 'testnet'
      let status = { ok: true, configured: false }
      try {
        status = await runWalletCli(config, [
          'wallet',
          'status',
          '--out',
          walletPath(config),
        ])
      } catch {
        status = { ok: true, configured: false }
      }
      if (status.configured === true) walletSession.markConfigured(true)
      let balance
      let balanceError = ''
      const lease =
        target.searchParams.get('balance') === '1' ? walletSession.acquire() : null
      try {
        if (lease) {
          try {
            const result = await runWalletCli(
              config,
              [
                'wallet',
                'balance',
                '--network',
                network,
                '--out',
                walletPath(config),
                '--password-stdin',
              ],
              { input: lease.password },
            )
            if (result.ok) {
              balance = {
                network,
                address: result.address,
                balanceDrops: result.balanceDrops,
                balanceRev: result.balanceRev,
              }
            } else {
              balanceError =
                typeof result.error?.message === 'string'
                  ? result.error.message
                  : 'balance unavailable'
            }
          } catch {
            balanceError = 'balance unavailable'
          }
        }
      } finally {
        lease?.release()
      }
      const state = walletSession.snapshot()
      let incoming = existsSync(walletIncomingPath(config))
      if (incoming && state.unlocked) {
        try {
          unlinkSync(walletIncomingPath(config))
          incoming = false
        } catch {
          // A stale incoming file is harmless; the import route validates it again.
        }
      }
      sendJson(res, 200, {
        schema: 'rhobuilder.wallet/v1',
        ok: true,
        path: walletPublic(config).path,
        configured: status.configured === true || walletPublic(config).configured,
        locked: state.locked,
        address: state.unlocked ? state.address || '' : '',
        networks: walletNetworks(config),
        incoming,
        tenant: walletTenant(),
        ...(balance ? { balance } : {}),
        ...(balanceError ? { balanceError } : {}),
      })
      return
    }
    if (path === '/wallet/connect') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      const ethAddress = typeof body.ethAddress === 'string' ? body.ethAddress.trim() : ''
      if (!ETH_ADDRESS_INPUT.test(ethAddress)) {
        sendJson(res, 400, {
          ok: false,
          kind: 'InvalidAddress',
          error: 'expected a 20-byte hex Ethereum address',
        })
        return
      }
      const result = await walletConnect(config, ethAddress)
      if (!result.ok) {
        walletFailure(res, result)
        return
      }
      sendJson(res, 200, {
        schema: 'rhobuilder.wallet-connect/v1',
        ok: true,
        readOnly: true,
        ethAddress: result.ethAddress || ethAddress,
        address: result.address,
      })
      return
    }
    if (path === '/wallet/balance') {
      const network = target.searchParams.get('network') || 'testnet'
      const address = (target.searchParams.get('address') || '').trim()
      if (!['devnet', 'testnet', 'mainnet'].includes(network)) {
        sendJson(res, 400, { ok: false, kind: 'InvalidNetwork', error: 'unknown network' })
        return
      }
      if (!REV_ADDRESS_INPUT.test(address)) {
        sendJson(res, 400, { ok: false, kind: 'InvalidAddress', error: 'expected a REV address' })
        return
      }
      const result = await walletBalanceByAddress(config, network, address)
      if (!result.ok) {
        walletFailure(res, result)
        return
      }
      sendJson(res, 200, {
        schema: 'rhobuilder.wallet-balance/v1',
        ok: true,
        network,
        address: result.address || address,
        balanceDrops: result.balanceDrops,
        balanceRev: result.balanceRev,
      })
      return
    }
    if (path === '/wallet/fund-address') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      if (body.confirm !== true) {
        sendJson(res, 400, { ok: false, error: 'confirm the faucet request first' })
        return
      }
      const network = typeof body.network === 'string' ? body.network : 'testnet'
      if (!['devnet', 'testnet', 'mainnet'].includes(network)) {
        sendJson(res, 400, { ok: false, kind: 'InvalidNetwork', error: 'unknown network' })
        return
      }
      const address = typeof body.address === 'string' ? body.address.trim() : ''
      if (!REV_ADDRESS_INPUT.test(address)) {
        sendJson(res, 400, { ok: false, kind: 'InvalidAddress', error: 'expected a REV address' })
        return
      }
      const key = `${network}:${address}`
      if (walletFaucetInFlight.has(key)) {
        sendJson(res, 429, {
          ok: false,
          kind: 'RateLimited',
          error: 'a faucet request for this address is already in progress',
          retryAfter: 5,
        })
        return
      }
      walletFaucetInFlight.add(key)
      try {
        const result = await walletFundByAddress(config, network, address)
        if (!result.ok) {
          walletFailure(res, result)
          return
        }
        sendJson(res, 200, {
          schema: 'rhobuilder.wallet-fund/v1',
          ok: true,
          network,
          address: result.address || address,
          amount: result.amount,
          deployId: result.deployId ?? null,
          faucet: result.faucet,
        })
      } finally {
        walletFaucetInFlight.delete(key)
      }
      return
    }
    if (path === '/wallet/export-keystore') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      const lease = walletSession.acquire()
      if (!lease) {
        sendJson(res, 409, {
          ok: false,
          kind: 'Locked',
          error: 'unlock the wallet first',
        })
        return
      }
      let result
      try {
        result = await walletExportKeystore(config, lease)
      } finally {
        lease.release()
      }
      if (!result.ok) {
        walletFailure(res, result)
        return
      }
      const address = typeof result.address === 'string' ? result.address : ''
      sendJson(
        res,
        200,
        {
          schema: 'rhobuilder.wallet-keystore/v1',
          ok: true,
          address,
          ethAddress: result.ethAddress,
          filename: `rhobuilder-${address || 'deployer'}.json`,
          document: result.document,
        },
        { 'cache-control': 'no-store' },
      )
      return
    }
    if (path === '/wallet/create') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      const password = typeof body.password === 'string' ? body.password : ''
      if (password.length < 8) {
        sendJson(res, 400, { ok: false, error: 'wallet password must be at least 8 characters' })
        return
      }
      const unlockVersion = walletSession.version()
      const result = await runWalletCli(
        config,
        ['wallet', 'create', '--out', walletPath(config), '--password-stdin'],
        { input: password },
      )
      if (!result.ok) {
        walletFailure(res, result)
        return
      }
      try {
        unlinkSync(walletIncomingPath(config))
      } catch {
        // No handoff was waiting.
      }
      if (!rememberWallet(password, result.address, { ifVersion: unlockVersion })) {
        sendJson(res, 409, {
          ok: false,
          kind: 'Locked',
          error: 'wallet state changed; unlock again',
        })
        return
      }
      sendJson(res, 200, { ok: true, address: result.address, ethAddress: result.ethAddress })
      return
    }
    if (path === '/wallet/import') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      const password = typeof body.password === 'string' ? body.password : ''
      if (!password) {
        sendJson(res, 400, { ok: false, error: 'a wallet password is required' })
        return
      }
      if (body.keystore === undefined && typeof body.privateKey !== 'string') {
        sendJson(res, 400, { ok: false, error: 'provide a keystore or a private key' })
        return
      }
      if (body.keystore === undefined && password.length < 8) {
        sendJson(res, 400, {
          ok: false,
          error: 'use at least 8 characters for a new wallet password',
        })
        return
      }
      const input = JSON.stringify(
        body.keystore !== undefined
          ? { password, keystore: body.keystore }
          : { password, secret: body.privateKey },
      )
      const unlockVersion = walletSession.version()
      const result = await runWalletCli(
        config,
        ['wallet', 'import', '--out', walletPath(config), '--stdin'],
        { input },
      )
      if (!result.ok) {
        walletFailure(res, result)
        return
      }
      try {
        unlinkSync(walletIncomingPath(config))
      } catch {
        // No handoff was waiting.
      }
      if (!rememberWallet(password, result.address, { ifVersion: unlockVersion })) {
        sendJson(res, 409, {
          ok: false,
          kind: 'Locked',
          error: 'wallet state changed; unlock again',
        })
        return
      }
      sendJson(res, 200, { ok: true, address: result.address, ethAddress: result.ethAddress })
      return
    }
    if (path === '/wallet/import-incoming') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      const password = typeof body.password === 'string' ? body.password : ''
      if (!password) {
        sendJson(res, 400, { ok: false, error: 'a wallet password is required' })
        return
      }
      const incomingPath = walletIncomingPath(config)
      if (!existsSync(incomingPath)) {
        sendJson(res, 404, { ok: false, error: 'no sign-in wallet is waiting' })
        return
      }
      let incoming
      try {
        incoming = readJson(incomingPath, null)
      } catch {
        incoming = null
      }
      if (
        !incoming ||
        typeof incoming !== 'object' ||
        typeof incoming.address !== 'string' ||
        !incoming.keystore ||
        typeof incoming.keystore !== 'object'
      ) {
        sendJson(res, 400, { ok: false, error: 'the sign-in wallet file is invalid' })
        return
      }
      const tenant = walletTenant()
      if (!tenant.address) {
        sendJson(res, 409, { ok: false, error: 'this studio has no REV sign-in address' })
        return
      }
      if (incoming.address !== tenant.address) {
        sendJson(res, 409, {
          ok: false,
          error: 'the sign-in wallet does not match this tenant address',
        })
        return
      }
      const unlocked = walletSession.snapshot()
      if (unlocked.unlocked && unlocked.address === tenant.address) {
        try {
          unlinkSync(incomingPath)
        } catch {
          // The handoff was already consumed.
        }
        sendJson(res, 200, { ok: true, address: unlocked.address })
        return
      }
      const unlockVersion = walletSession.version()
      const status = await runWalletCli(config, [
        'wallet',
        'status',
        '--out',
        walletPath(config),
      ])
      let result
      if (status.configured === true) {
        if (status.address !== tenant.address) {
          sendJson(res, 409, {
            ok: false,
            error: 'this tenant already has a different deploy wallet',
          })
          return
        }
        result = await runWalletCli(
          config,
          ['wallet', 'unlock', '--out', walletPath(config), '--password-stdin'],
          { input: password },
        )
      } else {
        result = await runWalletCli(
          config,
          ['wallet', 'import', '--out', walletPath(config), '--stdin'],
          { input: JSON.stringify({ password, keystore: incoming.keystore }) },
        )
      }
      if (!result.ok) {
        walletFailure(res, result)
        return
      }
      if (result.address !== tenant.address) {
        try {
          unlinkSync(walletPath(config))
        } catch {
          // The mismatched wallet did not land.
        }
        sendJson(res, 409, {
          ok: false,
          error: 'the encrypted key does not match the tenant address',
        })
        return
      }
      try {
        unlinkSync(incomingPath)
      } catch {
        // The handoff was already consumed.
      }
      if (!rememberWallet(password, result.address, { ifVersion: unlockVersion })) {
        sendJson(res, 409, {
          ok: false,
          kind: 'Locked',
          error: 'wallet state changed; unlock again',
        })
        return
      }
      sendJson(res, 200, { ok: true, address: result.address })
      return
    }
    if (path === '/wallet/unlock') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      const password = typeof body.password === 'string' ? body.password : ''
      if (!password) {
        sendJson(res, 400, { ok: false, error: 'a wallet password is required' })
        return
      }
      const unlockVersion = walletSession.version()
      const result = await runWalletCli(
        config,
        ['wallet', 'unlock', '--out', walletPath(config), '--password-stdin'],
        { input: password },
      )
      if (!result.ok) {
        walletFailure(res, result)
        return
      }
      if (!rememberWallet(password, result.address, { ifVersion: unlockVersion })) {
        sendJson(res, 409, {
          ok: false,
          kind: 'Locked',
          error: 'wallet state changed; unlock again',
        })
        return
      }
      sendJson(res, 200, {
        ok: true,
        address: result.address,
        ethAddress: result.ethAddress,
      })
      return
    }
    if (path === '/wallet/lock') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      const result = await walletSession.lock()
      if (!result.locked) {
        sendJson(res, 409, {
          ok: false,
          kind: 'Busy',
          error: 'the wallet is still in use; finish the operation and lock again',
        })
        return
      }
      sendJson(res, 200, { ok: true, locked: true })
      return
    }
    if (path === '/wallet/fund') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      if (body.confirm !== true) {
        sendJson(res, 400, { ok: false, error: 'confirm the faucet request first' })
        return
      }
      const network = typeof body.network === 'string' ? body.network : 'testnet'
      if (!['devnet', 'testnet', 'mainnet'].includes(network)) {
        sendJson(res, 400, { ok: false, error: 'unknown network' })
        return
      }
      const lease = walletSession.acquire()
      if (!lease) {
        sendJson(res, 409, { ok: false, error: 'unlock the wallet first' })
        return
      }
      const key = `${network}:${lease.address || 'deploy'}`
      if (walletFaucetInFlight.has(key)) {
        lease.release()
        sendJson(res, 429, {
          ok: false,
          kind: 'RateLimited',
          error: 'a faucet request for this wallet is already in progress',
          retryAfter: 5,
        })
        return
      }
      walletFaucetInFlight.add(key)
      const base = [
        'wallet',
        'fund',
        '--network',
        network,
        '--out',
        walletPath(config),
        '--password-stdin',
      ]
      try {
        const planned = await runWalletCli(config, [...base, '--plan'], {
          input: lease.password,
        })
        if (!planned.ok) {
          walletFailure(res, planned)
          return
        }
        const executeArgs = [...base, '--execute']
        if (network !== 'devnet') {
          executeArgs.push('--allow-live', '--confirm', String(planned.confirmation || ''))
        }
        const funded = await runWalletCli(config, executeArgs, {
          input: lease.password,
        })
        if (!funded.ok) {
          walletFailure(res, funded)
          return
        }
        sendJson(res, 200, sanitize(funded))
      } finally {
        lease.release()
        walletFaucetInFlight.delete(key)
      }
      return
    }
    if (path === '/wallet/deploy-plan') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      let project
      try {
        project = containedProject(config, body.project)
      } catch (error) {
        sendJson(res, error.status || 400, { ok: false, error: error.message })
        return
      }
      const network = typeof body.network === 'string' ? body.network : 'testnet'
      if (!['devnet', 'testnet', 'mainnet'].includes(network)) {
        sendJson(res, 400, { ok: false, error: 'unknown network' })
        return
      }
      const plan = await runWalletCli(config, [
        'deploy',
        'plan',
        '--project',
        project,
        '--network',
        network,
      ])
      if (!plan.ok) {
        walletFailure(res, plan)
        return
      }
      walletPlans.set(`${network}:${project}`, {
        at: Date.now(),
        confirmation: String(plan.confirmation || ''),
      })
      sendJson(res, 200, sanitize(plan))
      return
    }
    if (path === '/wallet/deploy') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      if (body.confirm !== true) {
        sendJson(res, 400, { ok: false, error: 'confirm the deploy first' })
        return
      }
      if (!walletSession.snapshot().unlocked) {
        sendJson(res, 409, { ok: false, error: 'unlock the wallet first' })
        return
      }
      let project
      try {
        project = containedProject(config, body.project)
      } catch (error) {
        sendJson(res, error.status || 400, { ok: false, error: error.message })
        return
      }
      const network = typeof body.network === 'string' ? body.network : 'testnet'
      if (!['devnet', 'testnet', 'mainnet'].includes(network)) {
        sendJson(res, 400, { ok: false, error: 'unknown network' })
        return
      }
      const entry = walletPlans.get(`${network}:${project}`)
      if (!entry || Date.now() - entry.at > WALLET_PLAN_TTL) {
        sendJson(res, 409, { ok: false, error: 'plan the deploy again before executing' })
        return
      }
      const lease = walletSession.acquire()
      if (!lease) {
        sendJson(res, 409, { ok: false, error: 'unlock the wallet first' })
        return
      }
      const args = [
        'deploy',
        'execute',
        '--project',
        project,
        '--network',
        network,
        '--wallet',
        walletPath(config),
        '--password-stdin',
        '--execute',
      ]
      if (network !== 'devnet') {
        args.push('--allow-live', '--confirm', entry.confirmation)
      }
      let result
      try {
        result = await runWalletCli(config, args, { input: lease.password })
      } finally {
        lease.release()
      }
      if (!result.ok) {
        walletFailure(res, result)
        return
      }
      walletPlans.delete(`${network}:${project}`)
      sendJson(res, 200, sanitize(result))
      return
    }
    if (path === '/design-validate') {
      if (!isJson(req)) {
        sendJson(res, 400, { ok: false, error: 'content-type must be application/json' })
        return
      }
      let raw
      try {
        raw = await readBody(req)
      } catch (error) {
        sendJson(res, error?.status || 400, { ok: false, error: String(error?.message ?? error) })
        return
      }
      let parsed
      try {
        parsed = JSON.parse(raw)
      } catch {
        sendJson(res, 400, { ok: false, error: 'body is not valid JSON' })
        return
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        sendJson(res, 400, { ok: false, error: 'design must be a JSON object' })
        return
      }
      sendJson(res, 200, await validateDesignBody(raw, config))
      return
    }
    if (path === '/design-save') {
      if (!isJson(req)) {
        sendJson(res, 400, { ok: false, error: 'content-type must be application/json' })
        return
      }
      let raw
      try {
        raw = await readBody(req)
      } catch (error) {
        sendJson(res, error?.status || 400, { ok: false, error: String(error?.message ?? error) })
        return
      }
      let parsed
      try {
        parsed = JSON.parse(raw)
      } catch {
        sendJson(res, 400, { ok: false, error: 'body is not valid JSON' })
        return
      }
      if (!parsed?.design || typeof parsed.design !== 'object' || Array.isArray(parsed.design)) {
        sendJson(res, 400, { ok: false, error: 'body.design must be a JSON object' })
        return
      }
      const report = await validateDesignBody(JSON.stringify(parsed.design), config)
      if (!report.ok) {
        sendJson(res, 200, {
          schema: 'rhobuilder.design-save/v1',
          ok: false,
          writes: false,
          report,
        })
        return
      }
      try {
        const saved = saveDesign(parsed, config)
        sendJson(res, 200, { ...saved, report })
      } catch (error) {
        if (error?.status === 409) {
          sendJson(res, 409, {
            ok: false,
            exists: true,
            path: error.path,
            error: String(error.message),
          })
          return
        }
        if (error?.status === 400) {
          sendJson(res, 400, { ok: false, error: String(error.message) })
          return
        }
        throw error
      }
      return
    }
    if (path === '/design-load') {
      let contained
      try {
        contained = containedDesignPath(config, target.searchParams.get('path') || '')
      } catch (error) {
        sendJson(res, error?.status || 400, {
          ok: false,
          error: String(error?.message ?? error),
        })
        return
      }
      if (statSync(contained.path).size > 1_000_000) {
        sendJson(res, 400, { ok: false, error: 'design file is too large' })
        return
      }
      let design
      try {
        design = JSON.parse(readFileSync(contained.path, 'utf8'))
      } catch {
        sendJson(res, 400, { ok: false, error: 'design file is not valid JSON' })
        return
      }
      sendJson(res, 200, {
        schema: 'rhobuilder.ui-design/v1',
        ok: true,
        path: contained.relative,
        design,
      })
      return
    }
    if (path === '/' || path === '/summary') {
      sendJson(res, 200, summary())
      return
    }
    if (path === '/studio/providers') {
      const providers = Array.isArray(config?.providers) ? config.providers : []
      sendJson(res, 200, {
        schema: 'rhobuilder.studio-providers/v1',
        providers,
        memoryCredentials: memoryCredentialState().enabled,
      })
      return
    }
    if (path === '/studio/catalog') {
      sendJson(res, 200, studioCatalog(ctx, config))
      return
    }
    if (path === '/studio/status') {
      sendJson(res, 200, studioStatus(ctx, config))
      return
    }
    if (path === '/studio/devnet') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      if (body.action !== 'up' || body.confirm !== true) {
        sendJson(res, 400, {
          ok: false,
          error: "the devnet action requires {action: 'up', confirm: true}",
        })
        return
      }
      if (body.token !== undefined && !STUDIO_TOKEN.test(String(body.token))) {
        sendJson(res, 400, { ok: false, error: 'invalid studio token' })
        return
      }
      const python = process.env.RHOBUILDER_PYTHON || 'python3'
      const script = join(ROOT, 'tools', 'devnet.py')
      let envelope
      try {
        const { stdout } = await execFileAsync(
          python,
          [script, 'up', '--json', '--execute', '--consent', 'local-devnet'],
          { cwd: ROOT, timeout: 300_000, maxBuffer: 2_000_000, env: process.env },
        )
        envelope = JSON.parse(stdout)
      } catch (error) {
        const stdout = typeof error?.stdout === 'string' ? error.stdout.trim() : ''
        try {
          envelope = stdout.startsWith('{') ? JSON.parse(stdout) : null
        } catch {
          envelope = null
        }
        if (!envelope) {
          sendJson(res, 500, {
            ok: false,
            error: String(error?.message ?? error),
          })
          return
        }
      }
      sendJson(res, 200, envelope)
      return
    }
    if (path === '/studio/preset') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      const token = String(body.token || '')
      if (!STUDIO_TOKEN.test(token)) {
        sendJson(res, 400, { ok: false, error: 'invalid studio token' })
        return
      }
      const report = await readiness(false, config)
      const modes = mergeModes(config, report)
      const requestedMode = String(body.mode || '').trim()
      const decision = resolveWorkMode(
        config,
        requestedMode || config?.defaults?.mode || 'vibe',
        modes,
      )
      if (!decision.ok) {
        sendJson(res, decision.code || 409, {
          schema: 'rhobuilder.studio-preset/v1',
          ok: false,
          error: decision.error,
          mode: decision.mode || '',
          requestedMode: decision.requestedMode || '',
          missing: decision.missing || [],
          hint: decision.hint || '',
          modeNotice: decision.modeNotice || '',
          modes,
        })
        return
      }
      const mode = decision.mode
      const modeMeta = modes[mode] || {}
      const profile = String(modeMeta.skillProfile || 'core')
      const floor = Array.isArray(config?.skillProfiles?.[profile])
        ? config.skillProfiles[profile]
        : []
      const requestedFamily = String(body.family || '')
      const family = requestedFamily || String(modeMeta.family || 'solo')
      const requestedSkills = Array.isArray(body.skills) ? body.skills : []
      let names = requestedSkills.length > 0 ? requestedSkills : [...floor]
      names = [...new Set([...floor, ...names])]
      if (sessionPresets.has(token)) await cleanupSessionPreset(token)
      let materialized
      try {
        materialized = await materializeSkills(token, names, config)
      } catch (error) {
        sendJson(res, error?.status || 500, { ok: false, error: String(error?.message ?? error) })
        return
      }
      const modeText = String(config?.modes?.[mode]?.instructions || '')
      let registered
      try {
        registered = await registerSessionPresets(
          ctx,
          config,
          family,
          token,
          materialized.root,
          modeText,
        )
      } catch (error) {
        rmSync(materialized.root, { recursive: true, force: true })
        sendJson(res, error?.status || 500, { ok: false, error: String(error?.message ?? error) })
        return
      }
      if (registered.fallback) {
        // No runtime registry: share the launcher-mounted family catalog. The console
        // warns that concurrent sessions in this family share their skill set.
        try {
          const shared = await exportSkillsInto(containedSharedSkillRoot(config), names, config)
          rmSync(materialized.root, { recursive: true, force: true })
          materialized = shared
        } catch (error) {
          sendJson(res, error?.status || 500, {
            ok: false,
            error: String(error?.message ?? error),
          })
          return
        }
      }
      writeModeSkill(materialized.root, mode, modeText)
      sessionPresets.set(token, {
        ...registered,
        token,
        family,
        mode,
        requestedMode: decision.requestedMode || mode,
        downgraded: false,
        selectable: decision.selectable !== false,
        degraded: decision.degraded === true,
        warnings: decision.warnings || [],
        missing: decision.missing || [],
        modeText,
        requiredSkills: floor,
        skillRoot: materialized.root,
        skills: materialized.skills,
      })
      writePreferences(config, mode)
      sendJson(res, 200, {
        schema: 'rhobuilder.studio-preset/v1',
        ok: true,
        token,
        mode,
        requestedMode: decision.requestedMode || mode,
        downgraded: false,
        selectable: decision.selectable !== false,
        degraded: decision.degraded === true,
        warnings: decision.warnings || [],
        family,
        familySource: requestedFamily ? 'explicit' : 'mode',
        profileSource: requestedSkills.length > 0 ? 'explicit' : 'mode',
        agentPreset: registered.agentPreset,
        fallback: registered.fallback,
        skillRoot: relative(studioBase(config), materialized.root).split(sep).join('/'),
        skills: materialized.skills,
        missing: decision.missing || [],
        hint: decision.hint || '',
        modeNotice: decision.modeNotice || '',
        modeInstruction: registered.fallback ? 'skill-only' : 'preset-and-skill',
        writes: true,
      })
      return
    }
    if (path === '/studio/skills') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      const token = String(body.token || '')
      const entry = sessionPresets.get(token)
      if (!entry) {
        sendJson(res, 404, { ok: false, error: 'unknown studio token' })
        return
      }
      const names = [
        ...new Set([
          ...(Array.isArray(entry.requiredSkills) ? entry.requiredSkills : []),
          ...(Array.isArray(body.skills) ? body.skills : []),
        ]),
      ]
      let root
      let materialized
      try {
        root = entry.fallback
          ? containedSharedSkillRoot(config)
          : containedSkillRoot(token, config)
        materialized = await exportSkillsInto(root, names, config)
      } catch (error) {
        sendJson(res, error?.status || 500, { ok: false, error: String(error?.message ?? error) })
        return
      }
      writeModeSkill(root, entry.mode, entry.modeText)
      entry.skillRoot = relative(studioBase(config), root).split(sep).join('/')
      entry.skills = materialized.skills
      sendJson(res, 200, {
        schema: 'rhobuilder.studio-skills/v1',
        ok: true,
        token,
        skills: materialized.skills,
        applies: 'next-turn',
        fallback: entry.fallback === true,
      })
      return
    }
    if (path === '/studio/bind') {
      const body = await readJsonBody(req, res, sendJson)
      if (!body) return
      const token = String(body.token || '')
      const entry = sessionPresets.get(token)
      if (!entry) {
        sendJson(res, 404, { ok: false, error: 'unknown studio token' })
        return
      }
      entry.sessionId = String(body.sessionId || '')
      sendJson(res, 200, {
        schema: 'rhobuilder.studio-bind/v1',
        ok: true,
        token,
        sessionId: entry.sessionId,
      })
      return
    }
    if (path === '/readiness') {
      sendJson(
        res,
        200,
        await readiness(target.searchParams.get('refresh') === '1', config),
      )
      return
    }
    if (path === '/registry') {
      sendJson(res, 200, readJson(join(ROOT, 'registry', 'primitives.json'), {}))
      return
    }
    if (path === '/network') {
      const name = target.searchParams.get('name') || 'devnet'
      if (!['devnet', 'testnet', 'mainnet'].includes(name)) {
        sendJson(res, 400, { ok: false, error: 'network must be devnet, testnet or mainnet' })
        return
      }
      sendJson(res, 200, await network(name, config))
      return
    }
    if (path === '/examples') {
      sendJson(res, 200, { schema: 'rhobuilder.ui-examples/v1', examples: examples() })
      return
    }
    if (path === '/project-status') {
      sendJson(res, 200, await projectStatus(config))
      return
    }
    if (path === '/preflight') {
      const name = target.searchParams.get('network') || 'testnet'
      if (name !== 'testnet') {
        sendJson(res, 400, { ok: false, error: 'preflight is testnet-only' })
        return
      }
      sendJson(res, 200, await preflight(config))
      return
    }
    if (path === '/scaffold-plan') {
      const fixture = target.searchParams.get('design') || ''
      const saved = target.searchParams.get('designPath') || ''
      const template = target.searchParams.get('template') || 'headless'
      const demo = target.searchParams.get('demo') === '1'
      let design = fixture
      let designFile
      if (saved) {
        let contained
        try {
          contained = containedDesignPath(config, saved)
        } catch (error) {
          sendJson(res, error?.status || 400, {
            ok: false,
            error: String(error?.message ?? error),
          })
          return
        }
        design = contained.relative
        designFile = contained.path
      } else {
        if (!/^[a-z0-9-]+\.json$/.test(fixture)) {
          sendJson(res, 400, { ok: false, error: 'design must be a fixture name or designPath' })
          return
        }
        designFile = join(ROOT, 'fixtures', 'designs', fixture)
      }
      if (!['full', 'headless'].includes(template)) {
        sendJson(res, 400, { ok: false, error: 'template must be full|headless' })
        return
      }
      const plan = await runBridge(
        'scaffold',
        {
          target: join(ROOT, '.rhobuilder-plan-preview'),
          design: designFile,
          template,
          demo,
          confirm: false,
        },
        bridgeConfig(config),
      )
      const files = Array.isArray(plan.plan?.files) ? plan.plan.files.length : 0
      sendJson(res, 200, {
        schema: 'rhobuilder.ui-scaffold-plan/v1',
        ok: true,
        design,
        template,
        demo,
        count: files,
        files: plan.plan?.files ?? [],
        writes: false,
        note: 'Plan only; no files written. Apply is a separate, explicitly confirmed chat action.',
      })
      return
    }
    if (path === '/evidence') {
      sendJson(res, 200, { schema: 'rhobuilder.ui-evidence/v1', evidence: summary().evidence })
      return
    }
    sendJson(res, 404, { ok: false, error: `unknown rhobuilder route ${path}` })
  } catch (error) {
    sendJson(res, 500, { ok: false, error: String(error?.message ?? error) })
  }
}

function brandIndex(html) {
  let out = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${TITLE}</title>`)
  out = out.replace(/<link\b[^>]*\brel=["'][^"']*icon[^"']*["'][^>]*>/gi, '')
  const head = [
    '<meta name="description" content="rhobuilder — design, reuse, scaffold and test rhovision dApps on rholo.">',
    '<meta name="theme-color" content="#0f766e">',
    '<link rel="icon" type="image/svg+xml" href="/rhobuilder-ui/rhobuilder-favicon.svg">',
    '<link rel="apple-touch-icon" href="/rhobuilder-ui/rhobuilder-favicon.svg">',
    '<style>:root{--rb-brand:#0f766e;--rb-brand-strong:#115e59}</style>',
  ].join('')
  if (out.includes('</head>')) out = out.replace('</head>', `${head}</head>`)
  else out = `${head}${out}`
  return out
}

function staticAsset(name, contentType) {
  return async () => {
    const body = readAsset(name)
    return new Response(body, {
      status: 200,
      headers: {
        'content-type': contentType,
        'cache-control': 'public, max-age=3600',
      },
    })
  }
}

const DOCS_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
}

function docsPage(title, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body style="font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:60px auto;padding:0 20px"><h1>${title}</h1>${body}</body></html>`
}

function sendDocs(res, req, status, body, type = 'text/html; charset=utf-8', cache = 'no-cache') {
  const headers = {
    'content-type': type,
    'cache-control': cache,
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(body),
  }
  res.writeHead(status, headers)
  if (req.method === 'HEAD') {
    res.end()
  } else {
    res.end(body)
  }
}

function docsHandler(req, res, ctx, config) {
  const admission = admitRequest(ctx, req)
  if ('rejection' in admission) {
    const page = docsPage(
      'Reopen the manual from the studio',
      '<p>This page is behind the studio browser token. Open it from the rhobuilder Docs button or the launch URL.</p>',
    )
    sendDocs(res, req, admission.rejection, page)
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD', 'content-type': 'text/plain' })
    res.end('use GET or HEAD')
    return
  }
  let target
  try {
    target = new URL(req.url ?? '/docs', 'http://127.0.0.1')
  } catch {
    sendDocs(res, req, 400, docsPage('Bad request', '<p>The docs path is invalid.</p>'))
    return
  }
  if (target.pathname === '/docs') {
    res.writeHead(302, { location: '/docs/', 'cache-control': 'no-cache' })
    res.end()
    return
  }
  let relativePath
  try {
    relativePath = decodeURIComponent(target.pathname.slice('/docs'.length))
  } catch {
    sendDocs(res, req, 400, docsPage('Bad request', '<p>The docs path is not valid URL encoding.</p>'))
    return
  }
  const cleaned = relativePath.replace(/^\/+/, '')
  if (
    cleaned.includes('\0') ||
    cleaned.includes('\\') ||
    cleaned.split('/').some((part) => part === '..') ||
    isAbsolute(cleaned)
  ) {
    sendDocs(res, req, 403, docsPage('Forbidden', '<p>That path is outside the manual.</p>'))
    return
  }
  const root = resolve(config?.docsRoot || join(ROOT, 'docs', 'book'))
  const indexPath = join(root, 'index.html')
  if (!existsSync(indexPath)) {
    sendDocs(
      res,
      req,
      503,
      docsPage(
        'The manual is not built',
        '<p>Run <code>make docs</code> (requires mdBook) or use the release tarball, which ships the built manual. The studio and CLI work without docs.</p>',
      ),
    )
    return
  }
  const requested = cleaned || 'index.html'
  let candidate = resolve(root, requested)
  let real
  let info
  try {
    real = realpathSync(candidate)
    info = statSync(real)
    if (info.isDirectory()) {
      candidate = join(candidate, 'index.html')
      real = realpathSync(candidate)
      info = statSync(real)
    }
  } catch {
    sendDocs(res, req, 404, docsPage('Not found', '<p>That page is not in the manual.</p>'))
    return
  }
  const realRoot = realpathSync(root)
  if (real !== realRoot && !real.startsWith(realRoot + sep)) {
    sendDocs(res, req, 403, docsPage('Forbidden', '<p>That path is outside the manual.</p>'))
    return
  }
  let body
  try {
    body = readFileSync(real)
  } catch {
    sendDocs(res, req, 404, docsPage('Not found', '<p>That page could not be read.</p>'))
    return
  }
  const type = DOCS_TYPES[real.slice(real.lastIndexOf('.')).toLowerCase()] || 'application/octet-stream'
  const cache = real.endsWith('.html') ? 'no-cache' : 'public, max-age=3600'
  sendDocs(res, req, 200, body, type, cache)
}

function wrapAuthorizeIndex(ctx, config) {
  const connection = ctx.connection
  if (!connection || typeof connection.authorizeIndex !== 'function') return
  if (connection.__rhobuilderEntryWrapped) return
  const original = connection.authorizeIndex.bind(connection)
  connection.authorizeIndex = (req, res) => {
    let url
    try {
      url = new URL(req?.url ?? '/', 'http://studio.invalid')
    } catch {
      url = new URL('/', 'http://studio.invalid')
    }
    const method = String(req?.method || 'GET').toUpperCase()
    if (
      (method === 'GET' || method === 'HEAD') &&
      ENTRY_PATHS.includes(url.pathname) &&
      url.pathname !== '/' &&
      url.searchParams.has('token')
    ) {
      res.writeHead(303, {
        location: `/?${url.searchParams.toString()}`,
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
      })
      res.end()
      return false
    }
    const captured = { status: 0, headers: {}, body: '' }
    const sink = {
      writeHead(status, headers) {
        captured.status = status
        captured.headers = headers || {}
        return this
      },
      setHeader(name, value) {
        captured.headers[name] = value
        return this
      },
      end(body) {
        if (body !== undefined) captured.body = String(body)
      },
      write() {},
      get headersSent() {
        return captured.status !== 0
      },
    }
    const allowed = original(req, sink)
    if (allowed) return true
    const redirect =
      captured.status >= 300 &&
      captured.status < 400 &&
      typeof captured.headers.location === 'string' &&
      captured.headers.location.length > 0
    if (redirect) {
      res.writeHead(captured.status, captured.headers)
      res.end(method === 'HEAD' ? undefined : captured.body || '')
      return false
    }
    authRequiredResponse({ method }, res, config)
    return false
  }
  connection.__rhobuilderEntryWrapped = true
}

export function apply(ctx, config = {}) {
  wrapAuthorizeIndex(ctx, config)
  installMemoryCredentials(ctx, config)
  if (typeof ctx.on === 'function') {
    ctx.on('api-session/removed', (sessionId) => {
      for (const [token, entry] of sessionPresets) {
        if (entry.sessionId === sessionId) void cleanupSessionPreset(token)
      }
    })
  }
  const web = ctx.webServer
  web.tapIndex(brandIndex)
  // `/` gets the explicit handler for the richest recovery copy. `/index.html` stays on
  // DSH's fallback so the synthetic index read cannot recurse; the authorizeIndex wrapper
  // above gives it the same branded projection and token canonicalisation.
  web.register({
    kind: 'exact',
    path: '/',
    handler: (req, res) => {
      void entryHandler(req, res, ctx, config)
    },
  })
  web.register({
    kind: 'exact',
    path: '/rhobuilder-ui/rhobuilder-mark.svg',
    resource: staticAsset('rhobuilder-mark.svg', 'image/svg+xml'),
  })
  web.register({
    kind: 'exact',
    path: '/rhobuilder-ui/rhobuilder-favicon.svg',
    resource: staticAsset('rhobuilder-favicon.svg', 'image/svg+xml'),
  })
  web.register({
    kind: 'exact',
    path: '/rhobuilder-ui/rhobuilder-wordmark.svg',
    resource: staticAsset('rhobuilder-wordmark.svg', 'image/svg+xml'),
  })
  web.register({
    kind: 'exact',
    path: '/rhobuilder/signed-out',
    handler: (req, res) => {
      signedOutHandler(req, res, config)
    },
  })
  web.register({
    kind: 'prefix',
    path: '/docs',
    handler: (req, res) => {
      docsHandler(req, res, ctx, config)
    },
  })
  web.register({
    kind: 'prefix',
    path: API,
    handler: (req, res) => {
      void apiHandler(req, res, ctx, config)
    },
  })
}
