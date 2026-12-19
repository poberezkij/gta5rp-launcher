import { button, icon, node } from '../core/dom.js'
import { post } from '../core/bridge.js'
import { syncSnow } from '../shell/winter.js'
import { render } from '../core/navigation.js'
import { presets, migrateTheme, themeFor, palette, hex, lightBackground } from '../domain/themes.js'

const selected = () => themeFor(window.safeMode ? 'original' : localStorage.skin)
function paint(theme) {
  const values = palette(theme)
  const body = document.body
  body.classList.toggle('light', lightBackground(theme.bg))
  body.style.setProperty(
    '--accentText',
    lightBackground(theme.bg) ? '#a34000' : values.accent,
  )
  for (const [k, v] of Object.entries(values)) if (hex.test(v)) body.style.setProperty('--' + k, v)
  body.style.setProperty('--radius', theme.radius + 'px')
  body.style.setProperty(
    '--soft',
    'color-mix(in srgb,var(--accent) ' + theme.glow * 0.12 + '%,transparent)',
  )
}
// Place a few glints just behind the same ellipse used by the reveal mask.
function paletteLight() {
  const layer = node('div', '', 'paletteLight')
  layer.setAttribute('aria-hidden', 'true')
  for (let i = 0; i < 32; i++) {
    const y = (i + 0.5) / 32
    const edge = Math.sqrt(1 - ((y - 0.5) / 1.15) ** 2) - 0.75
    const star = node('span')
    star.style.left = edge * 100 - ((i * 17) % 13) * 0.82 + 'vw'
    star.style.top = y * 100 + '%'
    star.style.animationDelay = -((i * 137) % 410) + 'ms'
    layer.append(star)
  }
  document.body.append(layer)
}

// Keep persistence synchronous. Only the visual update waits for the old frame.
export let themeTransition = null
function displayTheme(animate = false) {
  themeTransition?.skipTransition()
  themeTransition = null
  const root = document.documentElement
  root.classList.remove('themeSweep')
  document.querySelector('.paletteLight')?.remove()
  const update = () => {
    paint(selected().theme)
    document.querySelector('.themeEditor')?.refreshTheme()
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
    paletteLight()
  })
  themeTransition = transition
  transition.ready.catch(() => {}) // Interrupted transitions still run their update callback.
  transition.finished.finally(() => {
    if (themeTransition !== transition) return
    themeTransition = null
    root.classList.remove('themeSweep')
    document.querySelector('.paletteLight')?.remove()
  })
}

function sample(theme) {
  const view = node('span','','themeSample')
  view.setAttribute('aria-hidden','true')
  const colors = palette(theme)
  for (const key of ['accent','bg','surface','text','line','side','hint'])
    view.style.setProperty('--mini-' + key,colors[key])
  const menu = node('span','','sampleMenu')
  for (const glyph of ['house','server','newspaper']) menu.append(icon(glyph))
  const banner = node('span','','sampleBanner')
  banner.append(node('span'),node('span'),node('span'))
  const list = node('span','','sampleList')
  list.append(node('span'),node('span'),node('span'))
  view.append(menu,banner,list,node('span','','sampleFooter'))
  return view
}

function themePanel() {
  if (window.safeMode) {
    const recovery = node('div','','pref')
    recovery.append(node('b','Безопасный запуск'), button('Вернуть сохранённое оформление', () => {
      window.safeMode = false
      migrateTheme(localStorage,matchMedia('(prefers-color-scheme:light)').matches)
      appearance()
      render()
    }))
    return recovery
  }
  const editor = node('div','','themeEditor')
  const group = node('div','','themes')
  group.setAttribute('role','group')
  group.setAttribute('aria-label','Тема оформления')
  for (const {id,name,theme} of presets) {
    const pick = button('',() => {
      if (id === selected().id) return
      localStorage.skin = id
      displayTheme(true)
    })
    pick.dataset.skin = id
    const caption = node('span',name,'themeCaption')
    caption.append(icon('check'))
    pick.append(sample(theme),caption)
    group.append(pick)
  }
  editor.refreshTheme = () => {
    const id = selected().id
    for (const option of group.children)
      option.setAttribute('aria-pressed',String(option.dataset.skin === id))
  }
  editor.append(node('b','Тема оформления'),group)
  editor.refreshTheme()
  return editor
}

function appearance() {
  configureExtras()
  document.body.classList.toggle(
    'still',
    window.safeMode ||
      localStorage.motion === 'false' ||
      ((localStorage.motion ?? 'system') === 'system' && matchMedia('(prefers-reduced-motion: reduce)').matches),
  )
  document.body.classList.toggle('plain', localStorage.covers === 'false')
}
function configureExtras() {
  const body = document.body
  displayTheme()
  body.classList.toggle('solid', localStorage.glass === 'false')
  const season = window.safeMode ? 'off' : localStorage.season || 'off'
  body.classList.toggle(
    'winter',
    season === 'on' || (season === 'auto' && [11, 0, 1].includes(new Date().getMonth())),
  )
  syncSnow()
  post('scale:' + (window.safeMode ? '100' : localStorage.scale || '100'))
}


export { appearance, themePanel }
