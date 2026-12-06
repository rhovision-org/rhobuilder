import assert from 'node:assert/strict'
import test from 'node:test'

import { createRuntime } from './harness.mjs'

test('state updates survive re-renders and drive the rendered tree', async () => {
  const React = createRuntime()
  function Counter() {
    const [count, setCount] = React.useState(0)
    return React.createElement(
      'button',
      { onClick: () => setCount((value) => value + 1) },
      `count ${count}`,
    )
  }
  const root = React.render(Counter)
  assert.match(root.text(), /count 0/)
  await root.act(async () => {
    root.button().props.onClick()
  })
  assert.match(root.text(), /count 1/)
  assert.equal(root.button().props.disabled, undefined)
})

test('effects run, clean up on dependency change and clean up on unmount', async () => {
  const React = createRuntime()
  const log = []
  function Effectful() {
    const [count, setCount] = React.useState(0)
    React.useEffect(() => {
      log.push(`effect ${count}`)
      return () => log.push(`cleanup ${count}`)
    }, [count])
    return React.createElement(
      'button',
      { onClick: () => setCount((value) => value + 1) },
      `effect ${count}`,
    )
  }
  const root = React.render(Effectful)
  assert.deepEqual(log, ['effect 0'])
  await root.act(async () => {
    root.button().props.onClick()
  })
  assert.deepEqual(log, ['effect 0', 'cleanup 0', 'effect 1'])
  root.unmount()
  assert.deepEqual(log, ['effect 0', 'cleanup 0', 'effect 1', 'cleanup 1'])
})

test('async effects settle inside act', async () => {
  const React = createRuntime()
  function Async() {
    const [state, setState] = React.useState('idle')
    React.useEffect(() => {
      let live = true
      Promise.resolve().then(() => live && setState('done'))
      return () => {
        live = false
      }
    }, [])
    return React.createElement('span', null, state)
  }
  const root = React.render(Async)
  await root.act(async () => {})
  assert.equal(root.text(), 'done')
})

test('a conditional hook fails loudly instead of misrendering', () => {
  const React = createRuntime()
  function Conditional(props) {
    if (props.enabled) React.useState(0)
    return React.createElement('span', null, 'ok')
  }
  const root = React.render(Conditional, { enabled: false })
  assert.throws(() => root.rerender({ enabled: true }), /changed hook count/)
})

test('useSyncExternalStore re-renders when the store notifies', async () => {
  const React = createRuntime()
  let value = 'a'
  const listeners = new Set()
  const subscribe = (notify) => {
    listeners.add(notify)
    return () => listeners.delete(notify)
  }
  function StoreView() {
    const snapshot = React.useSyncExternalStore(subscribe, () => value)
    return React.createElement('span', null, snapshot)
  }
  const root = React.render(StoreView)
  assert.equal(root.text(), 'a')
  await root.act(async () => {
    value = 'b'
    for (const notify of listeners) notify()
  })
  assert.equal(root.text(), 'b')
})
