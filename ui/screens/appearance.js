import { button, node } from '../core/dom.js'
import { post } from '../core/bridge.js'

function themePanel() {
  const panel = node('div', '', 'themes')
  const colors = {
    orange: ['Закат', '#ff8a36'],
    gold: ['Золото', '#ffc928'],
    ice: ['Лёд', '#74cfff'],
    blue: ['Океан', '#569aff'],
    purple: ['Сирень', '#b395ff'],
    rose: ['Роза', '#ff81ad'],
    lime: ['Лайм', '#bcdf59'],
    green: ['Мята', '#53d4aa'],
    red: ['Коралл', '#ff7166'],
    sand: ['Песок', '#e6c691'],
    steel: ['Сталь', '#a8b8ce'],
    white: ['Серебро', '#eeeeef'],
  }
  const input = node('input')
  input.type = 'color'
  input.value = localStorage.tint || '#ff8a36'
  const value = node('code', input.value.toUpperCase())
  function select(entry, name) {
    const active = entry.dataset.theme === name
    entry.classList.toggle('picked', active)
    entry.setAttribute('aria-pressed', String(active))
  }
  function apply(name, color) {
    localStorage.accent = name
    localStorage.tint = color
    input.value = color
    appearance()
    value.textContent = color.toUpperCase()
    for (const entry of panel.children) select(entry, name)
  }
  for (const [key, [title, color]] of Object.entries(colors)) {
    const pick = button('', () => apply(key, color))
    const preview = node('span', '', 'themePreview')
    preview.setAttribute('aria-hidden', 'true')
    preview.append(node('span'))
    pick.append(preview, node('span', title))
    pick.dataset.theme = key
    pick.style.setProperty('--swatch', color)
    select(pick, localStorage.accent || 'orange')
    panel.append(pick)
  }
  input.oninput = () => apply('custom', input.value)
  const custom = node('label', '', 'accentPicker')
  const description = node('span')
  description.append(node('b', 'Акцент'), node('small', 'Кнопки, выделение и активные пункты меню'))
  custom.append(input, description, value)
  const editor = node('div')
  editor.append(panel, custom)
  return editor
}
function appearance() {
  configureExtras()
  const hex = /^#[a-f0-9]{6}$/i.test(localStorage.tint) ? localStorage.tint : '#ff8a36'
  document.body.style.setProperty('--accent', hex)
  document.body.style.setProperty('--soft', 'color-mix(in srgb,var(--accent) 12%,transparent)')
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  document.body.style.setProperty(
    '--ink',
    rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114 > 135 ? '#161419' : '#fff',
  )
  document.body.dataset.accent = localStorage.accent || 'orange'
  document.body.classList.toggle(
    'still',
    localStorage.motion === 'false' ||
      (localStorage.motion === 'system' && matchMedia('(prefers-reduced-motion: reduce)').matches),
  )
  document.body.classList.toggle('plain', localStorage.covers === 'false')
}
function configureExtras() {
  const body = document.body
  body.classList.toggle(
    'light',
    localStorage.scheme === 'light' ||
      (localStorage.scheme === 'auto' && matchMedia('(prefers-color-scheme:light)').matches),
  )
  body.classList.toggle('solid', localStorage.glass === 'false')
  const season = localStorage.season || 'off'
  body.classList.toggle(
    'winter',
    season === 'on' || (season === 'auto' && [11, 0, 1].includes(new Date().getMonth())),
  )
  post('scale:' + (localStorage.scale || '100'))
}

export { appearance, configureExtras, themePanel }
