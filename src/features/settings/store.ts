import type { Desktop, Values } from '../../bridge/ipc'
import { afterLaunch, settingKeys, validPreference } from '../../domain/preferences.ts'

type Backend = Pick<Desktop, 'read' | 'save'>
const keys = new Set([...settingKeys, 'server', 'favorites', 'developerSettings', 'watchSlots', 'slotThresholds'])
const managed = (key: string) => keys.has(key) || /^gameFor\.server\d{1,6}$/.test(key)
const migrationWarning = 'Не удалось перенести настройки. Сохранена прежняя локальная копия.'
const writeWarning = 'Не удалось записать настройки. Изменения могут пропасть после перезапуска.'

// Only after legacy repair. Do not copy URLs, the activity log or any consent flags.
function migrate(storage: Storage, repairs: ReadonlyMap<string, string>): Values {
  const values: Values = {}
  for (const key of new Set([...Object.keys(storage), ...repairs.keys()])) {
    if (!managed(key)) continue
    const value = repairs.get(key) ?? storage.getItem(key)
    if (value === null) continue
    if (key === 'developerSettings' && value !== 'true') continue
    if (key === 'slotThresholds') continue
    if (settingKeys.includes(key) && !validPreference(key, value)) continue
    values[key] = value
  }
  if ('minimize' in values || 'tray' in values) {
    values.afterLaunch = afterLaunch(values)
    delete values.minimize
    delete values.tray
  }
  if (values.watchSlots) {
    const slots: string[] = JSON.parse(values.watchSlots)
    let thresholds: unknown
    try { thresholds = JSON.parse(storage.getItem('slotThresholds') ?? '[]') } catch { thresholds = [] }
    const saved = Array.isArray(thresholds) ? thresholds : []
    values.slotThresholds = JSON.stringify(slots.map(id => {
      const count: unknown = saved.find(item => item?.id === id)?.count
      return { id, count: Number.isSafeInteger(count) && Number(count) > 0 ? count : 1 }
    }))
  }
  return values
}

// One in-flight write. A synchronous group of changes (import/reset) produces one snapshot.
export class LocalSettings {
  private dirty = false
  private pending?: Promise<boolean>
  private warned = false
  private constructor(
    private backend: Backend,
    private revision: number,
    private values: Values,
    private warn: (message: string) => void,
    readonly recovered = false,
  ) {}

  static async open(backend: Backend, legacy: Storage, temporary: boolean, warn: (message: string) => void,
    repairs: ReadonlyMap<string, string> = new Map()) {
    try {
      const existing = await backend.read()
      if (!existing && temporary) return
      const values = existing?.values ?? migrate(legacy, repairs)
      const store = new LocalSettings(backend, existing?.revision ?? 0, values, warn, !!existing?.recovered)
      if (existing?.recovered) warn('Открыта резервная копия. Изменения действуют до закрытия лаунчера.')
      if (!existing) {
        store.dirty = true
        await store.flush()
      }
      return store
    } catch {
      // Preserve inaccessible, damaged or newer data. Never initialize over it.
      warn(migrationWarning)
      return
    }
  }

  private change(key: string, value: string | null) {
    if ((this.values[key] ?? null) === value) return
    if (value === null) delete this.values[key]
    else this.values[key] = value
    if (this.recovered) return
    this.dirty = true
    void this.flush()
  }

  flush(): Promise<boolean> {
    if (!this.pending && this.dirty) {
      this.pending = Promise.resolve().then(async () => {
        try {
          while (this.dirty) {
            this.dirty = false
            const revision = await this.backend.save(this.revision, { ...this.values })
            if (revision !== this.revision + 1) throw Error('revision')
            this.revision = revision
            this.warned = false
          }
          return true
        } catch {
          this.dirty = true
          if (!this.warned) this.warn(writeWarning)
          this.warned = true
          return false
        } finally {
          this.pending = undefined
        }
      })
    }
    return this.pending ?? Promise.resolve(true)
  }

  // Mirror managed preferences into the WebView cache without replacing window.localStorage.
  // Keep the 0.8.89 cache usable for rollback even when the new store is authoritative.
  adapter(legacy: Storage): Storage {
    const getItem = (key: string) => managed(key) ? this.values[key] ?? null : legacy.getItem(key)
    const write = (key: string, value: string | null) => {
      if (managed(key)) this.change(key, value)
      if (this.recovered && managed(key)) return
      try {
        if (value === null) legacy.removeItem(key)
        else legacy.setItem(key, value)
      } catch (error) {
        if (!managed(key)) throw error
      }
    }
    const setItem = (key: string, value: string) => write(key, String(value))
    const removeItem = (key: string) => write(key, null)
    if (!this.recovered) for (const key of new Set([...Object.keys(legacy).filter(managed), ...Object.keys(this.values)])) {
      const value = getItem(key)
      if (legacy.getItem(key) !== value) write(key, value)
    }
    const names = () => [...Object.keys(legacy).filter(k => !managed(k)), ...Object.keys(this.values)]
    const methods = { getItem, setItem, removeItem, key: (i: number) => names()[i] ?? null,
      get length() { return names().length },
      clear() { throw Error('Use an explicit settings reset') },
    }
    return new Proxy(methods, {
      get: (target, key) => typeof key !== 'string' || Object.hasOwn(target, key)
        ? Reflect.get(target, key) : getItem(key) ?? undefined,
      set: (_, key, value) => { setItem(String(key), value); return true },
      deleteProperty: (_, key) => { removeItem(String(key)); return true },
      ownKeys: names,
      getOwnPropertyDescriptor: (_, key) => typeof key === 'string' && getItem(key) !== null
        ? { configurable: true, enumerable: true } : undefined,
    })
  }
}
