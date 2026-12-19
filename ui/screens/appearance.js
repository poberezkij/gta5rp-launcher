import { appStorage as localStorage } from '../core/storage.js'
import { runtime } from '../core/runtime.js'
import { post } from '../core/bridge.js'
import { render } from '../core/navigation.js'
import { presets, migrateTheme, themeFor, palette, hex, lightBackground } from '../domain/themes.js'

const colors = new Map(presets.map(({ theme }) => [theme, palette(theme)]))
const samples = presets.map(({ id, name, theme }) => ({ id, name, colors: colors.get(theme) }))
const selected = () => themeFor(window.safeMode ? 'original' : localStorage.skin)
function paint(theme) {
  const values = colors.get(theme)
  const body = document.body
  const light = lightBackground(theme.bg)
  body.classList.toggle('light', light)
  body.style.setProperty('--accentText', light ? '#a34000' : values.accent)
  for (const [k, v] of Object.entries(values)) if (hex.test(v)) body.style.setProperty('--' + k, v)
  body.style.setProperty('--radius', theme.radius + 'px')
  body.style.setProperty(
    '--soft',
    'color-mix(in srgb,var(--accent) ' + theme.glow * 0.12 + '%,transparent)',
  )
}
// Keep persistence synchronous. Only the visual update waits for the old frame.
export let themeTransition = null
function displayTheme(animate = false) {
  themeTransition?.skipTransition()
  themeTransition = null
  const root = document.documentElement
  root.classList.remove('themeSweep')
  runtime.settingsUi.paletteLight(false)
  const update = () => {
    paint(selected().theme)
  }
  if (
    !animate ||
    document.hidden ||
    document.body.classList.contains('still') ||
    !document.startViewTransition ||
    !CSS.supports('mask-image', 'linear-gradient(to right, transparent, black)')
  )
    return update()

  root.classList.add('themeSweep')
  const transition = document.startViewTransition(() => {
    if (themeTransition !== transition) return
    update()
    runtime.settingsUi.paletteLight(true)
  })
  themeTransition = transition
  transition.ready.catch(() => {}) // Interrupted transitions still run their update callback.
  transition.finished.finally(() => {
    if (themeTransition !== transition) return
    themeTransition = null
    root.classList.remove('themeSweep')
    runtime.settingsUi.paletteLight(false)
  })
}

export function themeModel() {
  return {
    safeMode: !!window.safeMode,
    skin: selected().id,
    presets: samples,
    select(id) {
      localStorage.skin = id
      displayTheme(true)
      return selected().id
    },
    restore() {
      window.safeMode = false
      migrateTheme(localStorage, matchMedia('(prefers-color-scheme:light)').matches)
      appearance()
      render()
    },
  }
}

export function appearance() {
  const body = document.body
  body.classList.toggle(
    'still',
    window.safeMode ||
      localStorage.motion === 'false' ||
      ((localStorage.motion ?? 'system') === 'system' && matchMedia('(prefers-reduced-motion: reduce)').matches),
  )
  displayTheme()
  body.classList.toggle('solid', localStorage.glass === 'false')
  const season = window.safeMode ? 'off' : localStorage.season || 'auto'
  body.classList.toggle(
    'winter',
    season === 'on' || (season === 'auto' && [11, 0, 1].includes(new Date().getMonth())),
  )
  runtime.syncSnow(localStorage.snowDensity)
  post('scale:' + (window.safeMode ? '100' : localStorage.scale || '100'))
}
