import { describe, expect, it, vi } from 'vitest'
import type { Snapshot, Values } from '../../bridge/ipc'
import { LocalSettings } from './store'
import { bindRuntime } from '../../../ui/core/runtime.js'
import { connectSettings, forgetTemporaryPreferences, preference, prepareStorage,
  savePreference, storedArray } from '../../../ui/core/storage.js'
import { migrateServer, repairPreferences } from '../../../ui/domain/preferences.js'

function legacy(values: Values = {}) {
  const data = { ...values }
  return Object.defineProperties(data, {
    getItem: { value: (key: string) => data[key] ?? null },
    setItem: { configurable: true, value: (key: string, value: string) => { data[key] = value } },
    removeItem: { value: (key: string) => { delete data[key] } },
  }) as Storage
}
function setup(initial: Snapshot | null = null) {
  const read = vi.fn(async () => initial)
  const save = vi.fn(async (revision: number, _values: Values) => revision + 1)
  const warn = vi.fn()
  const open = async (storage: Storage, temporary = false) => {
    const store = await LocalSettings.open({ read, save }, storage, temporary, warn)
    return { store, cache: store?.adapter(storage) }
  }
  return { read, save, warn, open }
}

const snapshot: Snapshot = { schema: 1, revision: 8, values: { skin: 'white', server: 'server26' } }

describe('0.8.89 to Rust preferences', () => {
  it('only carries allowed preferences, normalizes old switches and thresholds', async () => {
    const { save, open } = setup()
    const old = legacy({ skin: 'oled', tray: 'true', minimize: 'true', 'gameFor.server26': 'Legacy',
      favorites: '["server26","server2"]', directNoticeV1: 'updater', journal: 'ignored',
      watchSlots: '["server2"]', slotThresholds: '[{"id":"server2","count":20,"extra":42}]' })
    const { cache } = await open(old)
    expect(save).toHaveBeenCalledWith(0, { skin: 'oled', afterLaunch: 'tray', 'gameFor.server26': 'Legacy',
      favorites: old.favorites, watchSlots: old.watchSlots, slotThresholds: '[{"id":"server2","count":20}]' })
    expect(cache?.directNoticeV1).toBe('updater')
    expect(old.afterLaunch).toBe('tray')
    expect(old.getItem('minimize')).toBeNull()
  })
  it('honors native values, even if a stale WebView profile has different selections', async () => {
    const { save, open } = setup(structuredClone(snapshot))
    const old = legacy({ skin: 'oled', 'gameFor.server26': 'Enhanced', journal: 'keep' })
    const { cache } = await open(old)
    expect(cache?.getItem('skin')).toBe('white')
    expect(Object.keys(cache!)).toEqual(expect.arrayContaining(['skin', 'server', 'journal']))
    expect(cache?.getItem('gameFor.server26')).toBeNull()
    expect(old.server).toBe('server26')
    expect(save).not.toHaveBeenCalled()
  })
  it('opens a 0.8.97 snapshot without rewriting it and keeps rollback values current', async () => {
    const values = { skin: 'oled', scale: '110', afterLaunch: 'tray', 'gameFor.server26': 'Legacy',
      favorites: '["server26","server2"]', watchSlots: '["server2"]',
      slotThresholds: '[{"id":"server2","count":20}]' }
    const { save, open } = setup({ schema: 1, revision: 23, values: { ...values } })
    const old = legacy({ skin: 'white', journal: 'keep', minimize: 'true', 'gameFor.server26': 'Enhanced' })
    const { store, cache } = await open(old)
    expect(old).toEqual({ ...values, journal: 'keep' })
    expect(save).not.toHaveBeenCalled()
    cache!.setItem('scale', '120')
    await store!.flush()
    expect(save).toHaveBeenCalledExactlyOnceWith(23, { ...values, scale: '120' })
    expect(old.scale).toBe('120')
  })
  it('keeps damaged or newer settings when read fails', async () => {
    const { read, open, warn, save } = setup()
    read.mockRejectedValueOnce(Error('schema'))
    const old = legacy({ edition: 'Enhanced' })
    expect((await open(old)).store).toBeUndefined()
    expect(old.edition).toBe('Enhanced')
    expect(save).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledOnce()
  })
  it('does not seed a new file from inaccessible WebView storage', async () => {
    const { open, save } = setup()
    expect((await open(legacy(), true)).store).toBeUndefined()
    expect(save).not.toHaveBeenCalled()
  })
  it('repairs from the last good revision without importing stale values', async () => {
    const { open, warn, save } = setup({ ...snapshot, recovered: true })
    await open(legacy({ skin: 'oled' }))
    expect(save).toHaveBeenCalledWith(8, snapshot.values)
    expect(warn).toHaveBeenCalledOnce()
  })
  it('still saves to Rust when the compatibility cache is full', async () => {
    const { open, save } = setup(structuredClone(snapshot))
    const old = new Proxy(legacy(), {
      get(target, key) {
        if (key === 'setItem') return () => { throw Error('quota') }
        return Reflect.get(target, key)
      },
    })
    const { store, cache } = await open(old)
    cache!.skin = 'oled'
    await store!.flush()
    expect(cache!.skin).toBe('oled')
    expect(save).toHaveBeenCalledWith(8, { server: 'server26', skin: 'oled' })
  })
  it('batches an import and serializes subsequent writes', async () => {
    const { open, save } = setup(structuredClone(snapshot))
    const { store, cache } = await open(legacy())
    let release!: (n: number) => void
    const gate = new Promise<number>(resolve => { release = resolve })
    save.mockReturnValueOnce(gate)
    cache!.skin = 'oled'
    cache!.removeItem('server')
    await Promise.resolve()
    cache!.setItem('scale', '110')
    expect(save).toHaveBeenCalledExactlyOnceWith(8, { skin: 'oled' })
    release(9)
    await store!.flush()
    expect(save).toHaveBeenLastCalledWith(9, { skin: 'oled', scale: '110' })
  })
  it('retains failed changes in memory and retries without advancing revision', async () => {
    const { open, warn, save } = setup(structuredClone(snapshot))
    const { store, cache } = await open(legacy())
    save.mockRejectedValueOnce(Error('disk'))
    cache!.skin = 'oled'
    await store!.flush()
    expect(warn).toHaveBeenCalledOnce()
    expect(cache!.skin).toBe('oled')
    await store!.flush()
    expect(save).toHaveBeenLastCalledWith(8, { server: 'server26', skin: 'oled' })
    expect(save).toHaveBeenCalledTimes(2)
  })
})

describe('WebView quota failure during startup repair', () => {
  function prepareReadOnly() {
    const storage = legacy({
      lastServer: 'server26', favorites: '["server26","bad","server26"]', watchSlots: '{',
    })
    Object.defineProperty(storage, 'setItem', { value: () => { throw Error('quota') } })
    prepareStorage({ localStorage: storage })
    repairPreferences(storage, savePreference)
    migrateServer(storage, savePreference)
  }

  it('migrates repaired values when the old cache cannot save them', async () => {
    const { read, save, warn } = setup()
    bindRuntime({ ipc: { read, save }, openSettings: LocalSettings.open })
    prepareReadOnly()
    await connectSettings(warn)
    expect(save).toHaveBeenCalledExactlyOnceWith(0, {
      server: 'server26', favorites: '["server26"]', watchSlots: '[]', slotThresholds: '[]',
    })
    expect(warn).not.toHaveBeenCalled()
  })

  it('does not shadow a native profile with temporary repairs to its stale cache', async () => {
    const { read, save, warn } = setup({ schema: 1, revision: 12, values: {
      server: 'server2', favorites: '["server2"]', watchSlots: '["server4"]',
    } })
    bindRuntime({ ipc: { read, save }, openSettings: LocalSettings.open })
    prepareReadOnly()
    await connectSettings(warn)
    expect(preference('server')).toBe('server2')
    expect(storedArray('favorites')).toEqual(['server2'])
    expect(storedArray('watchSlots')).toEqual(['server4'])
    expect(save).not.toHaveBeenCalled()
  })

  it('clears unsaved per-server editions only on explicit reset', () => {
    const storage = legacy()
    Object.defineProperty(storage, 'setItem', { value: () => { throw Error('quota') } })
    prepareStorage({ localStorage: storage })
    expect(savePreference('gameFor.server26', 'Legacy')).toBe(false)
    forgetTemporaryPreferences(['edition'])
    expect(preference('gameFor.server26')).toBe('Legacy')
    forgetTemporaryPreferences(['edition'], true)
    expect(preference('gameFor.server26')).toBeNull()
  })
})
