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
  for (const key of invalid) storage.removeItem(key)
  return invalid
}
