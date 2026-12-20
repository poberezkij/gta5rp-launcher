import test from 'node:test'
import assert from 'node:assert/strict'
import { exportSettings, importedSettings, repairPreferences, settingKeys, validPreference } from '../src/domain/preferences.ts'
import { base, encode } from '../src/domain/themes.ts'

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

test('empty codes and retired-only exports cannot wipe the current preferences', () => {
  for (const empty of [{}, { launchMode: 'direct' }, { rotate: 'false', covers: 'true' }])
    assert.throws(() => importedSettings(empty, false))
  const defaults = JSON.parse(exportSettings({ getItem: () => null }))
  assert.deepEqual(importedSettings(defaults.values, false), { skin: 'original' })
})

test('portable settings exclude profile, history, local paths and corrupt values', () => {
  const values = {
    skin: 'oled', season: 'on', check: 'false', scale: 'bad', developerSettings: 'true',
    edition: 'Enhanced', 'gameFor.server26': 'Legacy', journal: 'log', favorites: '["server26"]',
    server: 'server26', directNoticeV1: 'updater', gamePath: 'local',
  }
  const code = JSON.parse(exportSettings({ getItem: key => values[key] ?? null }))
  assert.equal(code.format, 'GTA5RP-1')
  assert.deepEqual(code.values, { skin: 'oled', season: 'on', check: 'false', edition: 'Enhanced' })
  assert.deepEqual(importedSettings(code.values, false), code.values)
})

test('compact valid lists before migration without reporting damaged preferences', () => {
  const values = {
    favorites: '[' + ' '.repeat(4096) + '"server26"]',
    watchSlots: '["\\u0073erver2", "server3"]',
  }
  const repaired = repairPreferences({
    getItem: key => values[key] ?? null,
    setItem: (key, value) => { values[key] = value },
  })
  assert.deepEqual(repaired, [])
  assert.equal(values.favorites, '["server26"]')
  assert.equal(values.watchSlots, '["server2","server3"]')
})
