// Probe before importing the application. Even the WebView storage getter may throw.
let volatile = false
export function prepareStorage(scope) {
  try {
    scope.localStorage.getItem('skin')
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
    handler('Хранилище недоступно. Настройки действуют до закрытия лаунчера.')
  }
}

export function preference(key) {
  if (temporary.has(key)) return temporary.get(key)
  try { return localStorage.getItem(key) } catch { return null }
}

export function savePreference(key, value) {
  if (volatile && key === 'directNoticeV1') return false
  try {
    localStorage.setItem(key, String(value))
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

export function forgetTemporaryPreferences(keys) {
  for (const key of temporary.keys()) if (keys.includes(key) || key.startsWith('gameFor.')) temporary.delete(key)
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
