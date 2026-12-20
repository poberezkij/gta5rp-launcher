import test from 'node:test'
import assert from 'node:assert/strict'
import { presets, palette, base, encode, decode, lowContrast } from '../src/domain/themes.ts'

test('Contrast warning is clear on all presets and catches unreadable custom text', () => {
  for (const { theme } of presets) {
    const { bg, side, surface, text } = palette(theme)
    for (const color of [bg, side, surface]) assert.equal(lowContrast(text, color), false)
  }
  assert.equal(lowContrast('#101114', '#131415'), true)
})

test('All presets and manual overrides survive sharing', () => {
  for (const { theme } of presets) assert.deepEqual(decode(encode(theme)), theme)
  const theme = { ...base(true), radius: 0, depth: 200, glow: 0, hint: '#aabbcc', line: '#00ffee' }
  assert.deepEqual(decode(encode(theme)), theme)
})
test('Import rejects invalid colours, incomplete codes, unsupported versions and out of range values', () => {
  for (const key of ['accent', 'surface', 'line', 'radius', 'depth', 'glow'])
    assert.equal(decode(encode({ ...base(), [key]: '999' })), null)
  for (const code of [
    null,
    '',
    'GTA5RP-1:',
    'GTA5RP-1:javascript:',
    encode(base()) + ',1',
    encode(base()).replace('GTA5RP-1', 'GTA5RP-2'),
    encode({ ...base(), radius: -1 }),
  ])
    assert.equal(decode(code), null)
})
test('Depth affects only automatic colours and button text adapts to accent', () => {
  const t = { ...base(), depth: 0, side: '#663333' }
  assert.equal(palette(t).surface, t.bg)
  assert.equal(palette(t).side, t.side)
  assert.notEqual(palette(base(false, '#ffffff')).ink, palette(base(false, '#000000')).ink)
})
