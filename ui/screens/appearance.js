import { render } from '../core/navigation.js'
import { chooseColor, paintTrack } from './color.js'
import { button, icon, node, toast } from '../core/dom.js'
import { post } from '../core/bridge.js'
import { syncSnow } from '../shell/winter.js'
import {
  base,
  presets,
  encode,
  decode,
  palette,
  ranges,
  hex,
  lightBackground,
  lowContrast,
} from '../domain/themes.js'

const systemLight = () => matchMedia('(prefers-color-scheme:light)').matches
const scheme = () => localStorage.scheme || 'dark'
const slot = (mode) =>
  mode === 'light' || (mode === 'auto' && systemLight()) ? 'themeLight' : 'themeDark'
function current(mode = scheme()) {
  if (window.safeMode) return base()
  return (
    decode(localStorage[slot(mode)]) ||
    base(slot(mode) === 'themeLight', hex.test(localStorage.tint) ? localStorage.tint : undefined)
  )
}
function paint(theme) {
  const values = palette(theme)
  const body = document.body
  body.classList.toggle(
    'lowContrast',
    [values.bg, values.surface, values.side].some((c) => lowContrast(c, theme.text)),
  )
  body.classList.toggle('light', lightBackground(theme.bg))
  body.style.setProperty(
    '--accentText',
    lowContrast(values.accent, values.side) ? values.text : values.accent,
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
    paint(current())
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
const colors = [
  ['accent', 'Акцент', 'Кнопки и активные пункты меню'],
  ['bg', 'Фон', 'Основной цвет окна'],
  ['text', 'Текст', 'Заголовки и основной текст'],
  ['good', 'Успех', 'Онлайн и готовность к игре'],
  ['warn', 'Предупреждение', 'Нагрузка и заполненность сервера'],
  ['bad', 'Ошибка', 'Сбои и проблемы с запуском'],
  ['surface', 'Карточки', 'Фон блоков и всплывающих окон'],
  ['side', 'Панели', 'Меню и панель запуска'],
  ['hint', 'Подписи', 'Второстепенный текст'],
  ['line', 'Границы', 'Линии и разделители'],
]
const history = []
function themePanel() {
  if (window.safeMode)
    return button('Вернуть сохранённое оформление', () => {
      window.safeMode = false
      appearance()
      render()
    })
  let theme = current()
  const editor = node('div', '', 'themeEditor')
  const warning = node('div', '', 'contrastWarning')
  warning.append(
    node('b', 'Низкая контрастность текста'),
    button('Вернуть читаемые цвета', () => apply(base(slot(scheme()) === 'themeLight'))),
  )
  editor.append(warning)
  const sync = []
  function refresh() {
    const values = palette(theme)
    sync.forEach((fn) => fn(values))
  }
  editor.refreshTheme = () => {
    theme = current()
    refresh()
  }
  function apply(next, mode = scheme(), remember = true, animate = false) {
    if (mode === scheme() && encode(next) === encode(theme)) return
    if (remember) {
      history.push([scheme(), slot(mode), localStorage[slot(mode)]])
      if (history.length > 30) history.shift()
    }
    theme = next
    localStorage.scheme = mode
    localStorage[slot(mode)] = encode(theme)
    displayTheme(animate)
  }
  const install = (t) => apply(t, lightBackground(t.bg) ? 'light' : 'dark', true, true)
  const top = node('div', '', 'themeTop')
  const themeName = node('b')
  sync.push(
    () =>
      (themeName.textContent =
        presets.find((p) => encode(p.theme) === encode(theme))?.name || 'Своя тема'),
  )
  top.append(themeName)
  const modes = node('div', '', 'segments')
  for (const [key, label] of [
    ['auto', 'Как в системе'],
    ['dark', 'Тёмная'],
    ['light', 'Светлая'],
  ]) {
    const b = button(label, () => {
      if (key === scheme()) return
      const previous = theme
      localStorage.scheme = key
      theme = current()
      displayTheme(encode(previous) !== encode(theme))
    })
    sync.push(() => b.classList.toggle('chosen', scheme() === key))
    modes.append(b)
  }
  top.append(modes)
  const panel = node('div', '', 'themes')
  for (const { name, theme: t } of presets) {
    const pick = button('', () => install(t))
    const preview = node('span', '', 'themePreview')
    preview.setAttribute('aria-hidden', 'true')
    preview.append(node('span'))
    const v = palette(t)
    for (const [k, value] of Object.entries({
      swatch: v.accent,
      canvas: v.bg,
      side: v.side,
      tile: v.surface,
      text: v.text,
      hint: v.hint,
    }))
      preview.style.setProperty('--' + k, value)
    pick.append(preview, node('span', name))
    sync.push(() => {
      const active = encode(t) === encode(theme)
      pick.classList.toggle('picked', active)
      pick.setAttribute('aria-pressed', String(active))
    })
    panel.append(pick)
  }
  const basic = node('div', '', 'colorGrid')
  editor.append(top, panel, basic)
  const advanced = node('details', '', 'fineTune')
  function disclosure(title, glyph) {
    const summary = node('summary')
    summary.append(icon(glyph), node('b', title), icon('chevron-down'))
    return summary
  }
  const extra = node('div', '', 'colorGrid')
  advanced.append(disclosure('Дополнительные цвета и эффекты', 'sliders-horizontal'), extra)
  for (const [key, title, description] of colors) {
    const row = node('div', '', 'accentPicker')
    const picker = button(
      '',
      () => chooseColor(title, palette(theme)[key], (value) => apply({ ...theme, [key]: value })),
      'colorButton',
    )
    picker.setAttribute('aria-label', title)
    const field = node('input', '', 'hexValue')
    field.setAttribute('aria-label', title + ' HEX')
    field.maxLength = 7
    field.spellcheck = false
    const label = node('div')
    label.append(node('b', title))
    label.dataset.tip = description
    row.append(picker, label)
    if (base()[key] === null) {
      const auto = button('Авто', () => apply({ ...theme, [key]: null }))
      sync.push(() => (auto.disabled = theme[key] === null))
      row.append(auto)
    }
    row.append(field)
    field.onchange = () => {
      const value = field.value.trim().replace(/^#?/, '#').toLowerCase()
      if (hex.test(value)) apply({ ...theme, [key]: value })
      else {
        toast('Введите цвет в формате #FF8A36')
        refresh()
      }
    }
    field.onkeydown = (e) => {
      if (e.key === 'Enter') field.blur()
    }
    sync.push((v) => {
      picker.style.backgroundColor = v[key]
      field.value = v[key].toUpperCase()
    })
    ;(['accent', 'bg', 'text'].includes(key) ? basic : extra).append(row)
  }
  for (const [key, title] of [
    ['depth', 'Глубина панелей'],
    ['glow', 'Подсветка акцентом'],
    ['radius', 'Скругление углов'],
  ]) {
    const row = node('label', '', 'themeRange')
    const slider = node('input')
    slider.type = 'range'
    slider.min = ranges[key][0]
    slider.max = ranges[key][1]
    const value = node('span')
    let dragging = false
    slider.oninput = () => {
      apply({ ...theme, [key]: Number(slider.value) }, scheme(), !dragging)
      dragging = true
    }
    slider.onchange = slider.onblur = () => (dragging = false)
    sync.push(() => {
      slider.value = theme[key]
      paintTrack(slider)
      value.textContent = theme[key] + (key === 'radius' ? ' px' : '%')
      slider.disabled = key === 'depth' && !!theme.side && !!theme.surface
    })
    row.append(node('b', title), slider, value)
    ;(key === 'radius' ? editor : advanced).append(row)
  }
  const actions = node('div', '', 'themeActions')
  const code = node('input')
  code.placeholder = 'Вставьте код темы GTA5RP-1…'
  code.setAttribute('aria-label', 'Код темы')
  code.maxLength = 160
  const share = button('Поделиться темой', async () => {
    code.value = encode(theme)
    code.select()
    try {
      await navigator.clipboard.writeText(code.value)
      toast('Код темы скопирован')
    } catch {
      toast('Нажмите Ctrl+C, чтобы скопировать код')
    }
  })
  const load = button('Применить', () => {
    const t = decode(code.value.trim())
    if (!t) return toast('Неверный код темы GTA5RP')
    install(t)
    code.value = ''
    toast('Тема применена')
  })
  code.onkeydown = (e) => {
    if (e.key === 'Enter') load.click()
  }
  const undo = button('Отменить', () => {
    const [mode, key, saved] = history.pop()
    if (saved === undefined) localStorage.removeItem(key)
    else localStorage[key] = saved
    localStorage.scheme = mode
    theme = current()
    displayTheme(true)
  })
  sync.push(() => (undo.disabled = !history.length))
  actions.append(
    share,
    code,
    load,
    undo,
    button('По умолчанию', () => apply(base(slot(scheme()) === 'themeLight'), scheme(), true, true)),
  )
  const sharing = node('details', '', 'fineTune themeSharing')
  sharing.append(disclosure('Обмен темами', 'send'), actions)
  const tools = node('div', '', 'themeTools')
  const reset = actions.lastChild
  tools.append(undo, reset)
  top.insertBefore(tools, modes)
  undo.className = 'undoTheme'
  share.textContent = 'Скопировать код'
  editor.append(advanced, sharing)
  refresh()
  return editor
}
function appearance() {
  const oled = presets.find((p) => p.name === 'OLED').theme
  if (localStorage.themeDark === encode({ ...oled, radius: 3 }) && !localStorage.oledRadiusMigrated)
    localStorage.themeDark = encode(oled)
  localStorage.oledRadiusMigrated = '1'
  configureExtras()
  document.body.classList.toggle(
    'still',
    window.safeMode ||
      localStorage.motion === 'false' ||
      (localStorage.motion === 'system' && matchMedia('(prefers-reduced-motion: reduce)').matches),
  )
  document.body.classList.toggle('plain', localStorage.covers === 'false')
}
function configureExtras(event) {
  const body = document.body
  displayTheme(event?.type === 'change' && scheme() === 'auto')
  body.classList.toggle('solid', localStorage.glass === 'false')
  const season = window.safeMode ? 'off' : localStorage.season || 'off'
  body.classList.toggle(
    'winter',
    season === 'on' || (season === 'auto' && [11, 0, 1].includes(new Date().getMonth())),
  )
  syncSnow()
  post('scale:' + (window.safeMode ? '100' : localStorage.scale || '100'))
}

export function clearThemeHistory() {
  history.length = 0
}
export { appearance, configureExtras, themePanel }
