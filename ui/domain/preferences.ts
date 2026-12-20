import { decode, hex, legacyKeys, legacyTheme, presets } from './themes.ts'
type Values = Record<string, string>
type Save = (key: string, value: string) => boolean | void
type LaunchMode = 'open' | 'min' | 'tray'

function launchMode(value: unknown): value is LaunchMode {
  return value === 'open' || value === 'min' || value === 'tray'
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

// Old settings are read until the first change or import.
export function afterLaunch(storage: Storage | Values): LaunchMode {
  if (launchMode(storage.afterLaunch)) return storage.afterLaunch
  if (storage.minimize !== 'true') return 'open'
  return storage.tray === 'true' ? 'tray' : 'min'
}

// Web Storage has no transactions. Restore only successfully written keys.
export function applyPreferences(storage: Storage | Values, values: Record<string, string | null>) {
  const previous: [key: string, old: string | null][] = []
  try {
    for (const [key, value] of Object.entries(values)) {
      const old: string | null = typeof storage.getItem === 'function' ? storage.getItem(key) : storage[key] ?? null
      if (old === value) continue
      write(key, value)
      previous.push([key, old])
    }
    return ''
  } catch {
    let restored = true
    for (const [key, old] of previous.reverse()) {
      try { write(key, old) } catch { restored = false }
    }
    return restored ? 'Запись недоступна. Настройки не изменены.'
      : 'Не удалось вернуть часть настроек. Проверьте их перед запуском.'
  }
  function write(key: string, value: string | null) {
    if (value === null) {
      if (typeof storage.removeItem === 'function') storage.removeItem(key)
      else delete storage[key]
    } else if (typeof storage.setItem === 'function') storage.setItem(key, value)
    else storage[key] = value
  }
}

export function setAfterLaunch(storage: Storage | Values, mode: string) {
  if (!launchMode(mode)) return 'Неизвестный режим окна.'
  return applyPreferences(storage, { afterLaunch: mode, minimize: null, tray: null })
}

export function settingsClicks() {
  let target: string | null = null
  let start = 0
  let count = 0
  return (next: string | null, now: number) => {
    if (!next || next !== target || now - start > 3000) {
      count = 0
      target = next
      start = now
    }
    if (!next || ++count < 5) return false
    count = 0
    target = null
    return true
  }
}

export const settingKeys = [
  'onClose',
  'afterLaunch',
  'motion',
  'minimize',
  'check',
  'intro',
  'skin',
  'season',
  'snowDensity',
  'glass',
  'scale',
  'alerts',
  'tray',
  'ping',
  'edition',
]
const choices: Record<string, string> = {
  motion: 'true false system',
  scale: '90 100 110 120',
  season: 'auto off on',
  snowDensity: 'normal heavy soft',
  scheme: 'dark light auto',
  edition: 'Legacy Enhanced',
  afterLaunch: 'open min tray',
  onClose: 'tray exit',
}
// Older local exports may still include these two switches.
export function retiredNewsPreference(key: string, value: unknown) {
  return (key === 'covers' || key === 'rotate') && (value === 'true' || value === 'false')
}

export function validPreference(key: string, value: unknown): value is string {
  if ((!settingKeys.includes(key) && !legacyKeys.includes(key)) || typeof value !== 'string') return false
  if (key === 'skin') return presets.some(p => p.id === value)
  if (key.startsWith('theme')) return !!decode(value)
  if (['accent', 'tint'].includes(key)) return hex.test(value)
  return (choices[key] || 'true false').split(' ').includes(value)
}
// One-time import from the old WebView origin. Never transfer consent,
// error history, account identity or arbitrary localStorage entries via URL.
const serverId = /^server\d{1,6}$/
const favoriteLimit = 64
export function migratedEntries(values: unknown): [string, string][] {
  if (!record(values)) return []
  const options = ['motion','minimize','check','intro','tint','accent','season','scheme',
    'glass','scale','alerts','tray','ping','edition']
  return Object.entries(values).filter((entry): entry is [string, string] => {
    const [key, value] = entry
    if (typeof value !== 'string') return false
    if (options.includes(key)) return validPreference(key, value)
    if (key === 'launchMode') return ['direct','official','rage'].includes(value)
    if (key === 'server' || key === 'lastServer') return serverId.test(value)
    if (key !== 'favorites' && key !== 'readItems') return false
    try {
      const items: unknown = JSON.parse(value)
      return Array.isArray(items) && items.length <= (key === 'favorites' ? favoriteLimit : 100) && items.every(id =>
        typeof id === 'string' && (key === 'favorites' ? serverId.test(id) : id.length <= 256))
    } catch { return false }
  })
}

export function exportSettings(storage: Pick<Storage, 'getItem'>) {
  const values: Values = { skin: 'original' }
  for (const key of settingKeys) {
    const value = storage.getItem(key)
    if (validPreference(key, value)) values[key] = value
  }
  return JSON.stringify({ format: 'GTA5RP-1', values })
}

export function importedSettings(values: unknown, systemLight: boolean): Values {
  if (!record(values)) throw Error('Invalid settings')
  const current: Values = {}
  let hasPreference = false
  for (const [key, value] of Object.entries(values)) {
    if (retiredNewsPreference(key, value)) continue
    if (key === 'launchMode' && (value === 'direct' || value === 'official' || value === 'rage')) continue
    if (!validPreference(key, value)) throw Error('Invalid settings')
    hasPreference = true
    if (settingKeys.includes(key)) current[key] = value
  }
  // Imports replace every transferable preference. A blank/retired-only code must not reset them.
  if (!hasPreference) throw Error('Empty settings')
  if ('minimize' in current || 'tray' in current) {
    current.afterLaunch = afterLaunch(current)
    delete current.minimize
    delete current.tray
  }
  current.skin ??= legacyTheme(values,systemLight)
  return current
}
export function migrateServer(storage: Storage, save: Save = (key, value) => storage.setItem(key, value)) {
  const previous = storage.getItem('lastServer')
  if (previous === null) return
  if (!storage.getItem('server') && serverId.test(previous) && save('server', previous) === false) return
  storage.removeItem('lastServer')
}

export function repairPreferences(storage: Storage, save: Save = (key, value) => storage.setItem(key, value)) {
  const invalid = [...settingKeys,...legacyKeys].filter(
    (k) => storage.getItem(k) !== null && !validPreference(k, storage.getItem(k)),
  )
  const id = serverId
  for (const key of ['server', 'lastServer']) {
    const value = storage.getItem(key)
    if (value !== null && !id.test(value)) invalid.push(key)
  }
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (key?.startsWith('gameFor.') &&
        (!id.test(key.slice(8)) || !validPreference('edition', storage.getItem(key)))) invalid.push(key)
  }
  for (const key of invalid) storage.removeItem(key)
  for (const key of ['favorites', 'watchSlots']) {
    const raw = storage.getItem(key)
    if (raw === null) continue
    let list: unknown
    try { list = JSON.parse(raw) } catch {}
    const clean = Array.isArray(list) ? [...new Set(list.filter(v => typeof v === 'string' && id.test(v)))].slice(0, favoriteLimit) : []
    // Whitespace and escaped ASCII do not count as corruption, but they can exceed
    // the native per-value byte limit even with fewer than 64 valid server IDs.
    const normalized = JSON.stringify(clean)
    if (normalized !== raw) save(key, normalized)
    if (!Array.isArray(list) || list.length !== clean.length) invalid.push(key)
  }
  return invalid
}
