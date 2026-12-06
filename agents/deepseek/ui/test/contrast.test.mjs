import assert from 'node:assert/strict'
import test from 'node:test'

import { loadClient } from './harness.mjs'

function channel(value) {
  const c = value / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function fallback(value) {
  const match = String(value).match(/#[0-9a-f]{6}/i)
  return match ? match[0] : String(value)
}

function luminance(hex) {
  const value = fallback(hex).replace('#', '')
  const [r, g, b] = [0, 2, 4].map((offset) =>
    channel(Number.parseInt(value.slice(offset, offset + 2), 16)),
  )
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function ratio(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

test('fallback text colours meet WCAG AA on both light surfaces', () => {
  const { palette } = loadClient().internals
  const surfaces = ['#ffffff', '#f3f1eb']
  const colours = {
    ink: palette.ink,
    muted: palette.muted,
    error: palette.error,
    warn: palette.warn,
    ok: palette.ok,
  }
  for (const [name, colour] of Object.entries(colours)) {
    for (const surface of surfaces) {
      const value = ratio(colour, surface)
      assert.ok(value >= 4.5, `${name} ${colour} on ${surface} is ${value.toFixed(2)}:1`)
    }
  }
})

test('white text on the brand fill meets WCAG AA', () => {
  const { palette } = loadClient().internals
  const value = ratio('#ffffff', palette.brand)
  assert.ok(value >= 4.5, `white on ${palette.brand} is ${value.toFixed(2)}:1`)
})
