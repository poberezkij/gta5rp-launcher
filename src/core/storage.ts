import type { LocalSettings } from '../features/settings/store.ts'
import type { ReleaseEntry } from '../features/updates/archive.ts'
import { runtime } from './runtime.ts'

type Notify = (message: string) => void
const temporary = new Map<string, string>()
let volatile = false
let store: LocalSettings | undefined
let warn: Notify | undefined
// The native WebView storage is used until the agreement and legacy import have completed.
export let appStorage: Storage

type SettingsServices = {
  ipc: Parameters<typeof LocalSettings.open>[0]
  openSettings: typeof LocalSettings.open
}

export async function connectSettings(notify: Notify, services: SettingsServices = runtime) {
  // Repairs performed before reading the native profile may have hit WebView's quota.
  // They may seed a first migration, but must never override an existing Rust snapshot.
  const repairs = new Map<string, string>()
  for (const key of ['server', 'favorites', 'watchSlots']) {
    const value = temporary.get(key)
    if (value !== undefined) repairs.set(key, value)
  }
  store = await services.openSettings(services.ipc, appStorage, volatile, notify, repairs)
  if (store) {
    try {
      appStorage = store.adapter(appStorage)
      for (const key of repairs.keys()) temporary.delete(key)
    } catch {
      store = undefined
      notify('Не удалось подключить локальный профиль. Проверьте доступ к хранилищу.')
    }
  }
  return store?.recovered ?? false
}

export function flushSettings() {
  return store?.flush()
}

function memoryStorage(): Storage {
  const values = new Map<string, string>()
  const methods = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)) },
    removeItem: (key: string) => { values.delete(key) },
    key: (i: number) => [...values.keys()][i] ?? null,
    get length() { return values.size },
    clear: () => values.clear(),
  }
  return new Proxy(methods, {
    get: (target, key) => typeof key !== 'string' || Object.hasOwn(target, key)
      ? Reflect.get(target, key) : values.get(key),
    set: (_, key, value: unknown) => { methods.setItem(String(key), String(value)); return true },
    deleteProperty: (_, key) => { values.delete(String(key)); return true },
    ownKeys: () => [...values.keys()],
    getOwnPropertyDescriptor: (_, key) => typeof key === 'string' && values.has(key)
      ? { configurable: true, enumerable: true } : undefined,
  })
}

// Probe before importing the application. Even the WebView storage getter may throw.
export function prepareStorage(scope: { readonly localStorage?: Storage }) {
  store = undefined
  warn = undefined
  temporary.clear()
  try {
    const candidate = scope.localStorage
    if (!candidate) throw Error('Storage unavailable')
    candidate.getItem('skin')
    appStorage = candidate
    volatile = false
    return true
  } catch {
    appStorage = memoryStorage()
    volatile = true
    try {
      Object.defineProperty(scope, 'localStorage', { configurable: true, value: appStorage })
    } catch { /* The global property may be read-only. App modules use appStorage. */ }
    return false
  }
}

export function temporaryStorage() { return volatile }

export function onStorageFailure(handler: Notify) {
  warn = volatile ? undefined : handler
  if (volatile) handler('Хранилище WebView недоступно. История и подтверждения действуют до закрытия лаунчера.')
}

export function preference(key: string) {
  const cached = temporary.get(key)
  if (cached !== undefined) return cached
  try { return appStorage.getItem(key) } catch { return null }
}

export function savePreference(key: string, value: string) {
  if (volatile && key === 'directNoticeV1') return false
  try {
    appStorage.setItem(key, value)
    temporary.delete(key)
    return true
  } catch {
    // A failed acknowledgement must be requested again on the next launch.
    if (key !== 'directNoticeV1') temporary.set(key, value)
    if (warn) {
      const notify = warn
      warn = undefined
      notify('Не удалось сохранить настройки. Часть изменений действует только до закрытия лаунчера.')
    }
    return false
  }
}

export function forgetTemporaryPreferences(keys: readonly string[], resetGames = false) {
  for (const key of temporary.keys()) {
    if (keys.includes(key) || (resetGames && key.startsWith('gameFor.'))) temporary.delete(key)
  }
}

export interface SavedNotice {
  id: string
  title: string
  date: string
  server?: string
  source?: string
  desc?: string
  count?: number
}

function record(item: unknown): item is Record<string, unknown> {
  return !!item && typeof item === 'object' && !Array.isArray(item)
}

function notice(item: unknown): item is SavedNotice {
  return record(item) && typeof item.id === 'string' && typeof item.title === 'string' &&
    typeof item.date === 'string' && (item.desc === undefined || typeof item.desc === 'string') &&
    (item.server === undefined || typeof item.server === 'string') &&
    (item.source === undefined || typeof item.source === 'string') &&
    (item.count === undefined || (typeof item.count === 'number' && Number.isSafeInteger(item.count) && item.count > 0))
}

export function storedArray(key: 'favorites' | 'watchSlots' | 'readItems' | 'readArticles' | 'lastNoticeView'): string[]
export function storedArray(key: 'slotThresholds'): { id: string; count: number }[]
export function storedArray(key: 'slotAlerts' | 'failures'): SavedNotice[]
export function storedArray(key: 'releaseCache'): ReleaseEntry[]
export function storedArray(key: string): unknown[]
export function storedArray(key: string): unknown[] {
  try {
    const parsed: unknown = JSON.parse(preference(key) ?? '[]')
    if (!Array.isArray(parsed)) return []
    const items: unknown[] = parsed
    switch (key) {
      case 'favorites':
      case 'watchSlots':
      case 'readItems':
      case 'readArticles':
      case 'lastNoticeView':
        return items.filter(value => typeof value === 'string')
      case 'slotThresholds':
        return items.filter(row => record(row) && typeof row.id === 'string' &&
          typeof row.count === 'number' && Number.isSafeInteger(row.count) && row.count > 0)
      case 'slotAlerts':
      case 'failures':
        return items.filter(notice)
      case 'releaseCache':
        return items.filter(row => record(row) && typeof row.tag === 'string' &&
          typeof row.date === 'string' && typeof row.body === 'string')
      default: return items
    }
  } catch {
    return []
  }
}
