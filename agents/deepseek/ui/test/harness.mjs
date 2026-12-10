// Minimal stateful React runtime for the rhobuilder client tests.
//
// The production client is a factory-CJS module that receives React from the DSH shell.
// The render-only tests in client.test.mjs use a no-op React; this harness supplies real
// useState/useEffect/useMemo/useRef/useSyncExternalStore behaviour so tests can exercise
// transitions, busy guards, async races and focus management without adding a dependency.
//
// It is deliberately small: no concurrent features, portals, context or DOM. It throws on
// an unsupported hook rather than silently misrendering. It is never shipped.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const SOURCE = readFileSync(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8')

export function createRuntime() {
  let currentFiber = null
  const React = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children: children.flat(Infinity) }
    },
    useState,
    useEffect,
    useMemo,
    useRef,
    useSyncExternalStore,
    render(component, props = {}) {
      return renderRoot(component, props)
    },
  }

  function fail(message) {
    throw new Error(`test harness: ${message}`)
  }

  function hook(kind) {
    if (!currentFiber) fail(`${kind} called outside a component render`)
    const fiber = currentFiber
    const index = fiber.hookIndex++
    if (index >= fiber.hooks.length) {
      fiber.hooks.push({ kind })
    }
    const entry = fiber.hooks[index]
    if (entry.kind !== kind) {
      fail(`${kind} at hook ${index} but the previous render used ${entry.kind}`)
    }
    return entry
  }

  function useState(initial) {
    const fiber = currentFiber
    const entry = hook('state')
    if (!('value' in entry)) {
      entry.value = typeof initial === 'function' ? initial() : initial
    }
    const set = (next) => {
      const value = typeof next === 'function' ? next(entry.value) : next
      if (Object.is(value, entry.value)) return
      entry.value = value
      schedule(currentRootOf(fiber))
    }
    return [entry.value, set]
  }

  function depsChanged(entry, deps) {
    if (deps === undefined) return true
    if (!entry.deps) return true
    return deps.length !== entry.deps.length || deps.some((dep, i) => !Object.is(dep, entry.deps[i]))
  }

  function useEffect(effect, deps) {
    const fiber = currentFiber
    const entry = hook('effect')
    if (depsChanged(entry, deps)) {
      entry.deps = deps
      entry.effect = effect
      entry.cleanup = entry.cleanup ?? null
      entry.fiber = fiber
      currentRootOf(fiber).effects.push(entry)
    }
  }

  function useMemo(factory, deps) {
    const entry = hook('memo')
    if (depsChanged(entry, deps)) {
      entry.deps = deps
      entry.value = factory()
    }
    return entry.value
  }

  function useRef(initial) {
    const entry = hook('ref')
    if (!('current' in entry)) entry.current = initial
    return entry
  }

  function useSyncExternalStore(subscribe, getSnapshot) {
    const fiber = currentFiber
    const entry = hook('store')
    const value = getSnapshot()
    if (entry.subscribe !== subscribe) {
      if (entry.unsubscribe) entry.unsubscribe()
      entry.subscribe = subscribe
      entry.unsubscribe = subscribe(() => schedule(currentRootOf(fiber)))
    }
    entry.value = value
    return value
  }

  function currentRootOf(fiber) {
    let node = fiber
    while (node && node.parent) node = node.parent
    return node
  }

  function createFiber(parent, type, path) {
    return {
      parent,
      type,
      path,
      hooks: [],
      hookIndex: 0,
      children: [],
      output: null,
      ref: null,
      touched: false,
      unmounted: false,
      document: parent?.document,
    }
  }

  function renderRoot(component, props) {
    const root = {
      type: 'root',
      parent: null,
      path: 'root',
      hooks: [],
      hookIndex: 0,
      children: [],
      output: null,
      effects: [],
      dirty: false,
      rendering: false,
      touched: false,
      unmounted: false,
      document: props.document,
    }
    const fiber = createFiber(root, component, 'root.0')
    root.children = [fiber]
    fiber.document = root.document
    const api = {
      root,
      get tree() {
        return root.children
      },
      text() {
        return text(root.children)
      },
      findAll(predicate) {
        return findAll(root.children, predicate)
      },
      find(predicate) {
        return findAll(root.children, predicate)[0] ?? null
      },
      button(label) {
        return findAll(
          root.children,
          (node) =>
            node.type === 'button' &&
            (!label || text(node.children).toLowerCase().includes(String(label).toLowerCase())),
        )[0] ?? null
      },
      async act(fn) {
        const run = async () => {
          if (fn) await fn()
          await api.settle()
        }
        await run()
        return api
      },
      async settle() {
        for (let i = 0; i < 8; i += 1) {
          await Promise.resolve()
          flush()
          await Promise.resolve()
        }
        return api
      },
      unmount() {
        unmountFiber(fiber)
      },
      rerender(nextProps = {}) {
        fiber.props = { ...fiber.props, ...nextProps }
        root.dirty = true
        flush()
      },
    }
    fiber.props = props
    root.dirty = true
    flushRoot(root)
    return api
  }

  function schedule(root) {
    if (!root || root.unmounted) return
    root.dirty = true
    if (!root.rendering) {
      queueMicrotask(() => flushFor(root))
    }
  }

  function flushFor(root) {
    if (root.unmounted) return
    try {
      flushRoot(root)
    } catch (error) {
      // A rejected effect must surface in the test, not vanish in a microtask.
      root.error = error
      throw error
    }
  }

  function flush() {
    // Roots are independent; callers own one root. A global flush is used by act/settle.
    for (const root of ROOTS) flushRoot(root)
  }

  const ROOTS = new Set()

  function flushRoot(root) {
    if (root.unmounted) return
    for (let pass = 0; pass < 100; pass += 1) {
      if (root.dirty) {
        root.dirty = false
        root.rendering = true
        root.effects = []
        const fresh = createFiber(root, root.children[0]?.type, 'root.0')
        // Reuse the mounted fiber so hook state survives a re-render.
        const mounted = root.children[0]
        if (mounted && mounted.type === fresh.type) {
          mounted.hookIndex = 0
          mounted.touched = false
          root.children = [mounted]
          renderFiber(mounted)
          root.rendering = false
          root.dirty = root.dirty || false
          runEffects(root.effects)
          continue
        }
        root.children = [fresh]
        renderFiber(fresh)
        root.rendering = false
        runEffects(root.effects)
        continue
      }
      if (root.pendingUnmount) {
        root.pendingUnmount = false
        unmountFiber(root.children[0])
      }
      break
    }
    if (root.error) throw root.error
  }

  function runEffects(effects) {
    for (const entry of effects) {
      if (entry.unmounted) continue
      if (entry.cleanup) {
        const cleanup = entry.cleanup
        entry.cleanup = null
        cleanup()
      }
      const cleanup = entry.effect()
      entry.cleanup = typeof cleanup === 'function' ? cleanup : null
    }
  }

  function childFiber(parent, output, index) {
    const key = output?.props?.key ?? index
    const path = `${parent.path}.${key}`
    let fiber = parent.children.find((child) => child.key === key && child.type === output.type)
    if (!fiber) {
      fiber = createFiber(parent, output.type, path)
      fiber.key = key
      parent.children.push(fiber)
    }
    fiber.touched = true
    fiber.hookIndex = 0
    return fiber
  }

  function renderFiber(fiber) {
    if (fiber.unmounted) return
    if (typeof fiber.type !== 'function') return
    fiber.touched = true
    currentFiber = fiber
    let output
    try {
      output = fiber.type({ ...(fiber.props ?? {}) })
    } finally {
      currentFiber = null
    }
    fiber.output = renderNode(output, fiber, 0)
    pruneChildren(fiber)
    if (
      fiber.previousHookCount !== undefined &&
      fiber.previousHookCount !== fiber.hookIndex
    ) {
      fail(
        `${fiber.type.name || 'component'} changed hook count from ${fiber.previousHookCount} to ${fiber.hookIndex}`,
      )
    }
    if (fiber.hookIndex !== fiber.hooks.length) {
      fail(`${fiber.type.name || 'component'} used ${fiber.hookIndex} of ${fiber.hooks.length} hooks`)
    }
    fiber.previousHookCount = fiber.hookIndex
  }

  function pruneChildren(fiber) {
    for (const child of fiber.children) {
      if (!child.touched && !child.unmounted) unmountFiber(child)
    }
    fiber.children = fiber.children.filter((child) => child.touched && !child.unmounted)
  }

  function renderNode(node, parent, index) {
    if (node === null || node === undefined || typeof node === 'boolean') return null
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) {
      return node.map((child, i) => renderNode(child, parent, index + i)).filter((item) => item !== null)
    }
    const { type, props = {}, children = [] } = node
    if (typeof type === 'function') {
      const fiber = childFiber(parent, node, index)
      fiber.props = { ...props, children: children.length === 1 ? children[0] : children }
      renderFiber(fiber)
      return fiber
    }
    const host = {
      type,
      props,
      children: [],
      parent,
      path: `${parent.path}.${index}`,
      focusable: FOCUSABLE.has(type) && props.disabled !== true,
      focus() {
        if (this.document) this.document.activeElement = this
      },
      querySelectorAll(selector) {
        if (selector !== FOCUSABLE_SELECTOR) return []
        return findAll(this.children, (child) => child.focusable === true)
      },
      addEventListener() {},
      removeEventListener() {},
    }
    host.document = parent.document
    host.children = children
      .map((child, i) => renderNode(child, parent, index + i + 1))
      .filter((item) => item !== null)
    if (props.ref) {
      if (typeof props.ref === 'function') props.ref(host)
      else props.ref.current = host
    }
    return host
  }

  function unmountFiber(fiber) {
    if (!fiber || fiber.unmounted) return
    fiber.unmounted = true
    for (const entry of fiber.hooks) {
      if (entry.kind === 'effect' && entry.cleanup) {
        const cleanup = entry.cleanup
        entry.cleanup = null
        cleanup()
      }
      if (entry.kind === 'store' && entry.unsubscribe) {
        entry.unsubscribe()
        entry.unsubscribe = null
      }
    }
    for (const child of fiber.children) unmountFiber(child)
  }

  function track(root) {
    ROOTS.add(root)
    return root
  }

  // Patch renderRoot to track roots for the global act/settle flush.
  const originalRenderRoot = renderRoot
  renderRoot = function trackedRenderRoot(component, props) {
    const api = originalRenderRoot(component, props)
    if (api) track(api.root)
    return api
  }

  return React
}

const FOCUSABLE_SELECTOR =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
const FOCUSABLE = new Set(['button', 'input', 'select', 'textarea', 'a'])

export function loadClient(options = {}) {
  const React = createRuntime()
  let module
  const noop = () => {}
  const document = {
    activeElement: null,
    addEventListener: noop,
    removeEventListener: noop,
    querySelectorAll: (selector) =>
      selector === FOCUSABLE_SELECTOR
        ? findAll([...document.roots ?? []], (node) => node.focusable === true)
        : [],
    ...options.document,
  }
  const window = {
    __ModuleLoader__: { load: (loaded) => (module = loaded) },
    location: options.location ?? { href: 'http://studio.test/', assign: noop, origin: 'http://studio.test' },
    addEventListener: noop,
    removeEventListener: noop,
    ...options.window,
  }
  const location = window.location
  const sandbox = {
    window,
    document,
    location,
    ethereum: options.ethereum,
    navigator: { onLine: true, ...options.navigator },
    fetch:
      options.fetch ??
      (async () => {
        throw new Error('test harness: no fetch supplied')
      }),
    crypto: globalThis.crypto,
    AbortController,
    URL,
    URLSearchParams,
    Promise,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    console,
    ...(options.globals ?? {}),
  }
  vm.runInNewContext(SOURCE, sandbox, { filename: 'client.js' })
  if (!module) throw new Error('test harness: client module did not load')
  const applied = module.factory(() => React)
  const slots = new Map()
  const entries = []
  const ctx = {
    ...(options.ctx ?? {}),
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
  applied.apply(ctx)
  return {
    React,
    applied,
    entries,
    slots,
    ctx,
    document,
    location,
    internals: applied.internals,
    render(component, props = {}) {
      return React.render(component, { document, ...props })
    },
  }
}

function findAll(nodes, predicate, found = []) {
  for (const node of Array.isArray(nodes) ? nodes : [nodes]) {
    if (!node || typeof node !== 'object') continue
    if (predicate(node)) found.push(node)
    const children =
      node.type && typeof node.type === 'function' ? node.output : node.children
    findAll(children ?? [], predicate, found)
  }
  return found
}

function text(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(text).join(' ')
  if (!node || typeof node !== 'object') return ''
  const children = node.type && typeof node.type === 'function' ? node.output : node.children
  return text(children ?? [])
}
