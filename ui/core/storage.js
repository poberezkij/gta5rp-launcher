// Probe before importing the application. Even the WebView storage getter may throw.
import { runtime } from './runtime.js'

let volatile = false
let store
// The native WebView storage is used until the agreement and legacy import have completed.
export let appStorage

export async function connectSettings(notify) {
  // Repairs performed before reading the native profile may have hit WebView's quota.
  // They may seed a first migration, but must never override an existing Rust snapshot.
  const repairs = new Map(['server', 'favorites', 'watchSlots']
    .filter(key => temporary.has(key)).map(key => [key, temporary.get(key)]))
  store = await runtime.openSettings(runtime.ipc, appStorage, volatile, notify, repairs)
  if (store) {
    try {
      appStorage = store.adapter(appStorage)
      for (const key of repairs.keys()) temporary.delete(key)
    } catch {
      store = undefined
      notify('Не удалось подключить локальный профиль. Проверьте доступ к хранилищу.')
    }
  }
}

export function flushSettings() {
  return store?.flush()
}
export function prepareStorage(scope) {
  try {
    scope.localStorage.getItem('skin')
    appStorage = scope.localStorage
    return true
  } catch {
    const data = Object.create(null)
    const methods = {
      getItem: key => data[key] ?? null,
      setItem: (key, value) => { data[key] = String(value) },
      removeItem: key => { delete data[key] },
      key: i => Object.keys(data)[i] ?? null,
    }
    const memory = new Proxy(data, {
      get: (target, key) => key === 'length' ? Object.keys(target).length
        : Object.hasOwn(methods, key) ? methods[key] : target[key],
      set: (_, key, value) => { methods.setItem(key, value); return true },
    })
    Object.defineProperty(scope, 'localStorage', { configurable: true, value: memory })
    appStorage = memory
    volatile = true
    return false
  }
}

export function temporaryStorage() { return volatile }

const temporary = new Map()
let warn
export function onStorageFailure(handler) {
  warn = handler
  if (volatile) {
    warn = null
    handler('Хранилище WebView недоступно. История и подтверждения действуют до закрытия лаунчера.')
  }
}

export function preference(key) {
  if (temporary.has(key)) return temporary.get(key)
  try { return appStorage.getItem(key) } catch { return null }
}

export function savePreference(key, value) {
  if (volatile && key === 'directNoticeV1') return false
  try {
    appStorage.setItem(key, String(value))
    temporary.delete(key)
    return true
  } catch {
    // A failed acknowledgement must be requested again on the next launch.
    if (key !== 'directNoticeV1') temporary.set(key, String(value))
    if (warn) {
      const notify = warn
      warn = null
      notify('Не удалось сохранить настройки. Часть изменений действует только до закрытия лаунчера.')
    }
    return false
  }
}

export function forgetTemporaryPreferences(keys, resetGames = false) {
  for (const key of temporary.keys()) {
    if (keys.includes(key) || (resetGames && key.startsWith('gameFor.'))) temporary.delete(key)
  }
}

function storedArray(key) {
  try {
    const items = JSON.parse(preference(key) || '[]')
    return Array.isArray(items) ? items : []
  } catch {
    return []
  }
}

export { storedArray }
