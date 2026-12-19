import test from 'node:test'
import assert from 'node:assert/strict'
import { importedSettings, repairPreferences, settingKeys, validPreference } from '../ui/domain/preferences.js'
import { base, encode } from '../ui/domain/themes.js'

test('Recovery only clears corrupt preferences and preserves history', () => {
  const data = new Map(
    Object.entries({
      themeLight: encode(base(true)),
      themeDark: 'broken',
      scale: '999',
      edition: 'Enhanced',
      favorites: '["server2"]',
      playHistory: 'keep',
      check: 'false',
    }),
  )
  const repaired = repairPreferences({
    getItem: (key) => data.get(key) ?? null,
    removeItem: (key) => data.delete(key),
  })
  assert.deepEqual(repaired.sort(), ['scale', 'themeDark'])
  assert.equal(data.size, 5)
  assert.equal(data.get('check'), 'false')
  assert.equal(data.get('playHistory'), 'keep')
})
test('Import cannot enable reporting or override history', () => {
  assert.equal(validPreference('reporting', 'true'), false)
  assert.equal(validPreference('playHistory', 'true'), false)
  assert.equal(validPreference('scale', '110'), true)
  assert.equal(validPreference('themeDark', 'invalid'), false)
})

test('Old news switches are ignored without rejecting the rest of the transfer', () => {
  const values = { skin:'oled', covers:'false', rotate:'false', season:'off' }
  assert.deepEqual(importedSettings(values, false), {skin:'oled',season:'off'})
  assert.equal(settingKeys.includes('covers') || settingKeys.includes('rotate'), false)
  assert.throws(() => importedSettings({...values, covers: 'bad'}, false))
})
