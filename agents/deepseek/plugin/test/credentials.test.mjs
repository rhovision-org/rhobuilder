import assert from 'node:assert/strict'
import { mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  installCredentialGuard,
  installMemoryCredentials,
  memoryCredentialState,
} from '../credentials.js'

function guardHarness(config) {
  const handlers = []
  const ctx = {
    on(name, handler) {
      if (name === 'tools/pre-execute') handlers.push(handler)
    },
  }
  installCredentialGuard(ctx, config)
  assert.equal(handlers.length, 1)
  return async (name, args) => {
    let called = false
    const result = await handlers[0](
      { name, arguments: args },
      async () => {
        called = true
        return { ok: true }
      },
    )
    return { result, called }
  }
}

test('agent file and search tools cannot read process, home or outside paths', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'rhobuilder-guard-'))
  const outside = mkdtempSync(join(tmpdir(), 'rhobuilder-outside-'))
  const dshHome = join(outside, 'dsh')
  const config = { workspace, cwd: workspace, dshHome }
  const run = guardHarness(config)
  writeFileSync(join(workspace, 'readme.md'), 'ok\n')
  symlinkSync(join(outside, 'secret.txt'), join(workspace, 'escape.txt'))
  writeFileSync(join(outside, 'secret.txt'), 'outside\n')

  for (const [name, args] of [
    ['read', { file_path: 'readme.md' }],
    ['glob', { pattern: '*.md' }],
    ['grep', { pattern: 'ok', path: '.' }],
  ]) {
    const result = await run(name, args)
    assert.equal(result.called, true, `${name} normal workspace use`)
  }

  for (const [name, args] of [
    ['read', { file_path: '/proc/self/environ' }],
    ['read', { file_path: '/proc/self/mem' }],
    ['read', { file_path: join(dshHome, '.credentials.yaml') }],
    ['read', { file_path: join(outside, 'secret.txt') }],
    ['read', { file_path: join(workspace, '.ops', 'wallet', 'wallet.json') }],
    ['read', { file_path: join(workspace, 'changes', 'security', 'record.md') }],
    ['read', { file_path: 'escape.txt' }],
    ['glob', { pattern: '*', path: dshHome }],
    ['grep', { pattern: 'SECRET', path: '/proc' }],
    ['apply_patch', { input: '*** Begin Patch\n*** Update File: /etc/passwd\n*** End Patch' }],
    ['bash', { command: 'cat /proc/self/mem', description: 'read process memory' }],
    ['bash', { command: 'ls', workdir: dshHome, description: 'list outside' }],
  ]) {
    const result = await run(name, args)
    assert.equal(result.called, false, `${name} ${JSON.stringify(args)} must be denied`)
    assert.equal(result.result.kind, 'deny')
  }

  const benign = await run('bash', { command: 'pwd', description: 'print workspace' })
  assert.equal(benign.called, true)
})

test('memory credential seam reads a launch socket and never exposes it in state', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'rhobuilder-credential-'))
  const path = join(directory, 'credential.sock')
  const server = createServer((socket) => {
    // Model a launcher that delivers after the old 20 ms assumption.
    setTimeout(() => socket.end('launch-canary\n'), 50)
  })
  await new Promise((resolve) => server.listen(path, resolve))
  try {
  let resolveReady
  const ready = new Promise((resolve) => { resolveReady = resolve })
  const values = new Map()
  const credentials = {
    notifyUpdated(ref) { resolveReady(ref) },
    async resolve(ref) {
      return values.has(ref) ? { value: values.get(ref), source: 'file' } : undefined
    },
    async describe(ref) {
      return values.has(ref)
        ? { configured: true, source: 'file', writable: true }
        : { configured: false, writable: true }
    },
    async set(ref, value) {
      values.set(ref, value)
    },
    async unset(ref) {
      values.delete(ref)
    },
  }
  const ctx = { get: (name) => (name === 'credentials' ? credentials : undefined) }
  assert.equal(
    installMemoryCredentials(ctx, {
      memoryCredentials: true,
      providerRefs: ['DEEPSEEK_API_KEY'],
      credentialRef: 'DEEPSEEK_API_KEY',
      credentialSocket: path,
    }),
    true,
  )
  let timer
  try {
    const ref = await Promise.race([ready, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('launch credential was not delivered')), 2000)
    })])
    assert.equal(ref, 'DEEPSEEK_API_KEY')
  } finally {
    clearTimeout(timer)
  }
  const state = memoryCredentialState()
  assert.equal(state.enabled, true)
  assert.deepEqual(state.configuredRefs, ['DEEPSEEK_API_KEY'])
  assert.deepEqual(await credentials.resolve('DEEPSEEK_API_KEY'), {
    value: 'launch-canary',
    source: 'process-memory',
  })
  assert.doesNotMatch(JSON.stringify(state), /launch-canary/)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})
