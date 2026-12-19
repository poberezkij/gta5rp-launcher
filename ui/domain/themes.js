// The old colour format is read only for migration and importing previous settings.
const defaults = {
  dark: ['#101114', '#f6f6f8', '#58d4a2', '#ffba63', '#fa8787'],
  light: ['#f2f3f6', '#20232b', '#11744e', '#90520c', '#ba3434'],
}
export const hex = /^#[0-9a-f]{6}$/i
export const ranges = { depth: [0, 200], glow: [0, 200], radius: [0, 20] }
export function base(light = false, accent = '#ff8a36') {
  const [bg, text, good, warn, bad] = defaults[light ? 'light' : 'dark']
  return {
    accent,
    bg,
    text,
    good,
    warn,
    bad,
    surface: null,
    side: null,
    hint: null,
    line: null,
    depth: 100,
    glow: 100,
    radius: 10,
  }
}

export const presets = [
  ['original', 'Оригинал', '#ff8a36', '#101114'],
  ['oled', 'OLED', '#ffbe32', '#000000'],
  ['white', 'Белая', '#ff8a36', '#f3f5f8'],
].map(([id, name, accent, bg]) => {
  const theme = { ...base(id === 'white', accent), bg }
  if (id === 'oled') theme.depth = 40
  if (id === 'white') theme.surface = '#ffffff'
  return { id, name, theme }
})

export const themeFor = id => presets.find(p => p.id === id) || presets[0]
export const legacyKeys = ['scheme','themeLight','themeDark','tint','accent']

export function legacyTheme(values, systemLight) {
  const light = values.scheme === 'light' || (values.scheme === 'auto' && systemLight)
  const old = decode(values[light ? 'themeLight' : 'themeDark'])
  if (!old) return light ? 'white' : 'original'
  if (old.bg === '#000000') return 'oled'
  return lightBackground(old.bg) ? 'white' : 'original'
}

// Keep the previous settings together for rollback. Never export the backup.
export function migrateTheme(storage, systemLight) {
  const saved = storage.getItem('skin')
  if (saved && themeFor(saved).id === saved) return saved
  const old = Object.fromEntries(legacyKeys.map(k => [k,storage.getItem(k)]).filter(([,v]) => v !== null))
  const skin = legacyTheme(old,systemLight)
  try {
    if (Object.keys(old).length && storage.getItem('appearanceBefore852') === null)
      storage.setItem('appearanceBefore852',JSON.stringify(old))
    storage.setItem('skin',skin)
  } catch { /* Leave old values intact if the local store is full. */ }
  return skin
}

function luminance(color) {
  const [r, g, b] = color
    .slice(1)
    .match(/../g)
    .map((x) => {
      const n = parseInt(x, 16) / 255
      return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
    })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const lightBackground = (color) => luminance(color) > 0.179
export function lowContrast(a, b) {
  const x = luminance(a) + 0.05,
    y = luminance(b) + 0.05
  return Math.max(x, y) / Math.min(x, y) < 3
}
function mix(a, b, percent) {
  return (
    '#' +
    [1, 3, 5]
      .map((i) => {
        const val = (c) => parseInt(c.slice(i, i + 2), 16)
        return Math.round(val(a) + ((val(b) - val(a)) * percent) / 100)
          .toString(16)
          .padStart(2, '0')
      })
      .join('')
  )
}
export function palette(t) {
  const light = lightBackground(t.bg)
  const lift = (level) => mix(t.bg, '#ffffff', (level * t.depth) / 100)
  const surface = t.surface || lift(light ? 50 : 4)
  return {
    ...t,
    surface,
    side: t.side || lift(light ? 30 : 2),
    hint: t.hint || mix(surface, t.text, 67),
    line: t.line || mix(surface, t.text, 10),
    ink: lightBackground(t.accent) ? '#101114' : '#ffffff',
  }
}

const keys = Object.keys(base())
const prefix = 'GTA5RP-1:'
export const encode = (theme) => prefix + keys.map((k) => theme[k] ?? '').join(',')
export function decode(code) {
  if (typeof code !== 'string' || !code.startsWith(prefix) || code.length > 128) return null
  const fields = code.slice(prefix.length).split(',')
  if (fields.length !== keys.length) return null
  const result = base()
  for (const [i, key] of keys.entries()) {
    const value = fields[i]
    if (ranges[key]) {
      const [min, max] = ranges[key]
      if (!/^\d{1,3}$/.test(value) || +value < min || +value > max) return null
      result[key] = +value
    } else if (hex.test(value)) result[key] = value.toLowerCase()
    else if (value !== '' || result[key] !== null) return null
  }
  return result
}
