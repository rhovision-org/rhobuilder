// Shared memory-only model-provider credentials and the agent read fence.
//
// Interactive keys are held only in this process. The launcher may deliver a launch-time
// key over a one-shot inherited file descriptor for explicit headless/persistent use; it
// is never read from environment variables, DSH files or browser storage here.
import { existsSync, realpathSync } from 'node:fs'
import { createConnection } from 'node:net'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'

let enabled = false
let providerRefs = new Set()
let configuredRefs = new Set()
let clearedRefs = []
let clear = () => []
let values = new Map()

function stateRefs(config) {
  return new Set(
    [
      ...(Array.isArray(config?.providerRefs) ? config.providerRefs : []),
      ...(Array.isArray(config?.providers) ? config.providers.map((item) => item?.ref) : []),
    ]
      .map((value) => String(value ?? ''))
      .filter(Boolean),
  )
}

function receiveLaunchCredential(socketPath, ref, credentials) {
  if (typeof socketPath !== 'string' || socketPath.length === 0) return
  if (typeof ref !== 'string' || ref.length === 0) return
  let value = ''
  try {
    const socket = createConnection(socketPath)
    socket.setEncoding('utf8')
    socket.on('data', (chunk) => {
      if (value.length < 65_536) value += chunk
    })
    socket.on('end', () => {
      const secret = value.replace(/\r?\n$/, '')
      value = ''
      if (secret) void credentials.set(ref, secret)
    })
    socket.on('error', () => {
      value = ''
    })
  } catch {
    value = ''
  }
}

export function installMemoryCredentials(ctx, config) {
  if (config?.memoryCredentials !== true) return false
  const credentials =
    (typeof ctx.get === 'function' ? ctx.get('credentials') : undefined) ?? ctx.credentials
  if (
    !credentials ||
    typeof credentials.resolve !== 'function' ||
    typeof credentials.describe !== 'function' ||
    typeof credentials.set !== 'function' ||
    typeof credentials.unset !== 'function'
  ) {
    throw new Error('rhobuilder memory credential mode requires the DSH credentials service')
  }
  const refs = stateRefs(config)
  if (enabled) {
    providerRefs = new Set([...providerRefs, ...refs])
    return true
  }
  const original = {
    resolve: credentials.resolve.bind(credentials),
    describe: credentials.describe.bind(credentials),
    set: credentials.set.bind(credentials),
    unset: credentials.unset.bind(credentials),
  }
  const notify = (ref) => {
    try {
      if (typeof credentials.notifyUpdated === 'function') credentials.notifyUpdated(ref)
      else if (typeof ctx.emit === 'function') ctx.emit('credentials/reference-updated', ref)
    } catch {
      // A listener failure must not make a credential lock or write fail.
    }
  }
  providerRefs = refs
  configuredRefs = new Set()
  clearedRefs = []
  values = new Map()
  credentials.resolve = async (ref) => {
    const name = String(ref)
    if (!providerRefs.has(name)) return original.resolve(ref)
    const value = values.get(name)
    return value === undefined ? undefined : { value, source: 'process-memory' }
  }
  credentials.describe = async (ref) => {
    const name = String(ref)
    if (!providerRefs.has(name)) return original.describe(ref)
    const configured = values.has(name)
    return {
      configured,
      ...(configured ? { source: 'process-memory' } : {}),
      writable: true,
    }
  }
  credentials.set = async (ref, value) => {
    const name = String(ref)
    if (!providerRefs.has(name)) return original.set(ref, value)
    if (typeof value !== 'string' || value.length === 0) {
      throw new Error('provider credential values must be non-empty')
    }
    values.set(name, value)
    configuredRefs.add(name)
    notify(name)
  }
  credentials.unset = async (ref) => {
    const name = String(ref)
    if (!providerRefs.has(name)) return original.unset(ref)
    values.delete(name)
    configuredRefs.delete(name)
    notify(name)
  }
  clear = () => {
    const cleared = [...configuredRefs]
    values.clear()
    configuredRefs.clear()
    for (const ref of cleared) notify(ref)
    return cleared
  }
  enabled = true
  if (config.credentialSocket && config.credentialRef) {
    receiveLaunchCredential(config.credentialSocket, config.credentialRef, credentials)
  }
  // Remove provider refs left by older file-backed builds without ever returning them
  // through the memory seam. Unrelated DSH records and refs are left untouched.
  void (async () => {
    for (const ref of providerRefs) {
      try {
        const described = await original.describe(ref)
        if (described?.configured === true && described.source === 'file') {
          await original.unset(ref)
          clearedRefs.push(ref)
        }
      } catch {
        // The file store reports its own errors; the memory seam still refuses it.
      }
    }
  })()
  return true
}

export function memoryCredentialState() {
  return {
    enabled,
    configuredRefs: [...configuredRefs],
    purgedRefs: [...clearedRefs],
  }
}

export function clearMemoryCredentials() {
  return clear()
}

function within(root, target) {
  const rel = relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function nearestReal(path) {
  let probe = path
  while (!existsSync(probe)) {
    const parent = dirname(probe)
    if (parent === probe) break
    probe = parent
  }
  try {
    return realpathSync(probe)
  } catch {
    return null
  }
}

function workspaceConfig(config) {
  const workspace = resolve(String(config?.workspace || config?.cwd || process.cwd()))
  let real = workspace
  try {
    real = realpathSync(workspace)
  } catch {
    // A missing workspace fails closed in pathAllowed.
  }
  const dshHome = config?.dshHome ? resolve(String(config.dshHome)) : ''
  return { workspace, real, dshHome }
}

function sensitivePath(config, target) {
  const rel = relative(config.workspace, target).split(sep).join('/')
  const name = basename(target)
  return (
    !within(config.workspace, target) ||
    name === '.credentials.yaml' ||
    rel === '.ops' ||
    rel.startsWith('.ops/') ||
    rel === 'changes/security' ||
    rel.startsWith('changes/security/') ||
    (config.dshHome && within(config.dshHome, target))
  )
}

function pathAllowed(raw, config) {
  if (typeof raw !== 'string' || raw.trim() === '' || raw.includes('\0')) return false
  const cwd = config.real || config.workspace
  const target = resolve(cwd, raw)
  if (sensitivePath(config, target)) return false
  const real = nearestReal(target)
  if (real === null || !within(config.real, real)) return false
  return true
}

function patchPaths(input) {
  const paths = []
  if (typeof input !== 'string') return paths
  for (const match of input.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)) {
    paths.push(match[1].trim())
  }
  for (const match of input.matchAll(/^\*\*\* Move to: (.+)$/gm)) {
    paths.push(match[1].trim())
  }
  return paths
}

const DENIED_BASH = [
  /(?:^|[\s/])proc\/(?:self|\d+)(?:\/|$)/,
  /\/proc\/[^/\s]*\/(?:mem|environ|maps|root)(?:\/|$)/,
  /\.credentials\.yaml/,
  /\/run\/credentials\b/,
  /\b(?:gcore|gdbserver|ptrace)\b/,
  /RHOBUILDER_CREDENTIAL_FD/,
]

function denied(exec) {
  return {
    kind: 'deny',
    reason: `rhobuilder credential guard denied tool "${exec.name}"`,
    info: {
      name: 'RHOBUILDER_CREDENTIAL_GUARD',
      code: 'RHOBUILDER_CREDENTIAL_GUARD_DENIED',
    },
  }
}

export function installCredentialGuard(ctx, config) {
  if (typeof ctx?.on !== 'function') return false
  const settings = workspaceConfig(config)
  ctx.on('tools/pre-execute', async (exec, next) => {
    const args = exec?.arguments ?? exec?.args ?? {}
    if (exec.name === 'bash') {
      const command = typeof args.command === 'string' ? args.command : ''
      const workdir = typeof args.workdir === 'string' ? args.workdir : undefined
      if (workdir !== undefined && !pathAllowed(workdir, settings)) return denied(exec)
      if (DENIED_BASH.some((pattern) => pattern.test(command))) return denied(exec)
      return next()
    }
    if (exec.name === 'apply_patch') {
      const paths = patchPaths(args.input)
      if (paths.length === 0 || paths.some((path) => !pathAllowed(path, settings))) {
        return denied(exec)
      }
      return next()
    }
    if (['read', 'read_image', 'write', 'edit'].includes(exec.name)) {
      if (!pathAllowed(args.file_path, settings)) return denied(exec)
      return next()
    }
    if (['glob', 'grep'].includes(exec.name)) {
      if (args.path !== undefined && !pathAllowed(args.path, settings)) return denied(exec)
      if (
        typeof args.pattern === 'string' &&
        (isAbsolute(args.pattern) || args.pattern.includes('\0'))
      ) {
        return denied(exec)
      }
      return next()
    }
    return next()
  })
  return true
}
