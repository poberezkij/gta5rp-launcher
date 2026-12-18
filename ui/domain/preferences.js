import { decode, hex } from './themes.js'
export const settingKeys = [
  'onClose',
  'motion',
  'minimize',
  'check',
  'intro',
  'covers',
  'themeDark',
  'themeLight',
  'tint',
  'accent',
  'season',
  'snowDensity',
  'scheme',
  'glass',
  'scale',
  'alerts',
  'rotate',
  'tray',
  'ping',
  'launchMode',
  'edition',
]
const choices = {
  motion: 'true false system',
  scale: '90 100 110 120',
  season: 'auto off on',
  snowDensity: 'normal heavy soft',
  scheme: 'dark light auto',
  edition: 'Legacy Enhanced',
  launchMode: 'direct official rage',
  onClose: 'tray exit',
}
export function validPreference(key, value) {
  if (!settingKeys.includes(key) || typeof value !== 'string') return false
  if (key.startsWith('theme')) return !!decode(value)
  if (['accent', 'tint'].includes(key)) return hex.test(value)
  return (choices[key] || 'true false').split(' ').includes(value)
}
export function repairPreferences(storage) {
  const invalid = settingKeys.filter(
    (k) => storage.getItem(k) !== null && !validPreference(k, storage.getItem(k)),
  )
  const id = /^server\d+$/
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
    let list
    try { list = JSON.parse(raw) } catch {}
    const clean = Array.isArray(list) ? [...new Set(list.filter(v => typeof v === 'string' && id.test(v)))] : []
    if (!Array.isArray(list) || list.length !== clean.length) {
      storage.setItem(key, JSON.stringify(clean))
      invalid.push(key)
    }
  }
  return invalid
}
