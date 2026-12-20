import { expect, it } from 'vitest'
import { appStorage, preference, prepareStorage, savePreference, storedArray,
  temporaryStorage } from '../../../ui/core/storage.ts'
import { importedSettings, migratedEntries } from '../../../ui/domain/preferences.ts'
import { base, decode, encode } from '../../../ui/domain/themes.ts'

it('operates with an inaccessible nonconfigurable WebView storage property', () => {
  const scope = Object.defineProperty({}, 'localStorage', {
    get() { throw new Error('denied') },
  })
  expect(prepareStorage(scope)).toBe(false)
  expect(temporaryStorage()).toBe(true)
  expect(savePreference('directNoticeV1', 'updater')).toBe(false)
  expect(preference('directNoticeV1')).toBeNull()
  appStorage.setItem('skin', 'white')
  expect(Object.keys(appStorage)).toEqual(['skin'])
  expect(appStorage.length).toBe(1)
  expect(appStorage.key(0)).toBe('skin')
  delete appStorage.skin
  expect(preference('skin')).toBeNull()
  expect(appStorage.length).toBe(0)
})

it('validates each cached row without discarding other records or replacing the stored data', () => {
  prepareStorage({})
  const notice = { id: 'active', title: 'Mirror', date: '2026-12-19', server: 'server26' }
  const release = { tag: 'v0.9.0', date: '2026-12-19', body: 'Изменения' }
  for (const key of ['slotAlerts', 'failures'] as const) {
    const source = JSON.stringify([null, 'old', { ...notice, count: -1 }, { ...notice, desc: [] }, notice])
    appStorage.setItem(key, source)
    expect(storedArray(key)).toEqual([notice])
    expect(appStorage.getItem(key)).toBe(source)
  }
  appStorage.setItem('releaseCache', JSON.stringify([null, { tag: 4 }, { ...release, body: [] }, release]))
  expect(storedArray('releaseCache')).toEqual([release])
  appStorage.setItem('watchSlots', '[1,"server26",null]')
  appStorage.setItem('slotThresholds', '[{"id":"server26","count":0},{"id":"server26","count":5}]')
  expect(storedArray('watchSlots')).toEqual(['server26'])
  expect(storedArray('slotThresholds')).toEqual([{ id: 'server26', count: 5 }])
  appStorage.setItem('slotThresholds', '{')
  expect(storedArray('slotThresholds')).toEqual([])
})

it('preserves positional legacy theme codes and rejects malformed imported values', () => {
  const legacy = 'GTA5RP-1:#ff8a36,#000000,#f6f6f8,#58d4a2,#ffba63,#fa8787,,,,,100,100,10'
  expect(encode({ ...base(), bg: '#000000' })).toBe(legacy)
  expect(decode(legacy)?.bg).toBe('#000000')
  expect(importedSettings({ themeDark: legacy, minimize: 'true', tray: 'true' }, false))
    .toEqual({ skin: 'oled', afterLaunch: 'tray' })
  for (const raw of [null, [], { skin: ['white'] }, { themeDark: {} }, { launchMode: ['rage'] }]) {
    expect(() => importedSettings(raw, false)).toThrow()
    expect(migratedEntries(raw)).toEqual([])
  }
})
