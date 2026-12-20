import test from 'node:test'
import assert from 'node:assert/strict'
import { presets, palette, lowContrast } from '../src/domain/themes.ts'
test('all presets have readable foregrounds', () => {
  assert.deepEqual(presets.map(p => p.name), ['Оригинал', 'OLED', 'Белая'])
  for (const { name, theme } of presets) {
    const p = palette(theme)
    for (const bg of [p.bg, p.side, p.surface])
      for (const fg of [p.text, p.hint]) assert.ok(!lowContrast(fg, bg), name + ' ' + fg + ' ' + bg)
  }
})
