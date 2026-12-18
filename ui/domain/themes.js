// The share format carries colours and bounded numbers only. Keep the key order stable.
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
  ['GTA5RP', '#ff8a36', '#101114'],
  ['OLED', '#ffbe32', '#000000'],
  ['Лёд', '#74cfff', '#0c151e'],
  ['Мята', '#53d4aa', '#0d1917'],
  ['Сирень', '#b395ff', '#151220'],
  ['Сакура', '#ff81ad', '#20131b'],
  ['Океан', '#569aff', '#0b1121'],
  ['Коралл', '#ff7166', '#1b1012'],
  ['Лайм', '#bcdf59', '#12170f'],
  ['Песок', '#e6c691', '#191611'],
  ['Графит', '#eeeeef', '#141415'],
  ['Бумага', '#e3a328', '#f7f5ef'],
].map(([name, accent, bg]) => {
  const theme = { ...base(name === 'Бумага', accent), bg }
  if (name === 'OLED') Object.assign(theme, { depth: 40, radius: 3 })
  return { name, theme }
})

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
