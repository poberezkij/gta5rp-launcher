import type { ThemeModel } from '../../src/features/settings/model.ts'
import { applyPreferences } from '../domain/preferences.ts'
import { toast } from '../core/dom.ts'
import { appStorage as localStorage } from '../core/storage.ts'
import { runtime } from '../core/runtime.ts'
import { post } from '../core/bridge.ts'
import { render } from '../core/navigation.ts'
import { presets, migrateTheme, themeFor, palette, hex, lightBackground, type Theme } from '../domain/themes.ts'

const samples = presets.map(({ id, name, theme }) => ({ id, name, colors: palette(theme) }))
const selected = () => themeFor(window.safeMode ? 'original' : localStorage.getItem('skin'))
function paint({ id, theme }: { id: string; theme: Theme }) {
  const values = samples.find(sample => sample.id === id)?.colors ?? palette(theme)
  const body = document.body
  const light = lightBackground(theme.bg)
  body.classList.toggle('light', light)
  body.style.setProperty('--accentText', light ? '#a34000' : values.accent)
  for (const [k, v] of Object.entries(values)) if (typeof v === 'string' && hex.test(v)) body.style.setProperty('--' + k, v)
  body.style.setProperty('--radius', theme.radius + 'px')
  body.style.setProperty(
    '--soft',
    'color-mix(in srgb,var(--accent) ' + theme.glow * 0.12 + '%,transparent)',
  )
}
// Keep persistence synchronous. Only the visual update waits for the old frame.
export let themeTransition: ViewTransition | null = null
function displayTheme(animate = false) {
  themeTransition?.skipTransition()
  themeTransition = null
  const root = document.documentElement
  root.classList.remove('themeSweep')
  runtime.settingsUi.paletteLight(false)
  const update = () => {
    paint(selected())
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
  const finish = () => {
    if (themeTransition !== transition) return
    themeTransition = null
    root.classList.remove('themeSweep')
    runtime.settingsUi.paletteLight(false)
  }
  void transition.finished.then(finish, finish)
}

export function themeModel(): ThemeModel {
  return {
    safeMode: !!window.safeMode,
    skin: selected().id,
    presets: samples,
    select(id) {
      if (themeFor(id).id !== id) return selected().id
      const error = applyPreferences(localStorage, { skin: id })
      if (error) {
        toast(error)
        return selected().id
      }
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
  runtime.syncSnow(localStorage.getItem('snowDensity') ?? 'normal')
  post('scale:' + (window.safeMode ? '100' : localStorage.scale || '100'))
}
