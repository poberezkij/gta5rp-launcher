// Only non-essential UI preferences may fall back to memory. Cloud restores
// and required agreements keep their own transactional persistence.
const temporary = new Map()
let warn
export function onStorageFailure(handler) {
  warn = handler
}

export function preference(key) {
  if (temporary.has(key)) return temporary.get(key)
  try { return localStorage.getItem(key) } catch { return null }
}

export function savePreference(key, value) {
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
