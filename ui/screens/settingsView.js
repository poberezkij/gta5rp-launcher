import { appStorage as localStorage } from '../core/storage.js'
import { button, content, icon, node, toast } from '../core/dom.js'
import { render } from '../core/navigation.js'
import { state } from '../core/state.js'
import { settingsClicks } from '../domain/preferences.js'
import { syncSnow } from '../shell/winter.js'

export function bindSettingsShortcut() {
  const clicked = settingsClicks()
  document.addEventListener('click', event => {
    const target = event.target.closest('#settings, .subnav h2')
    const source = target ? target.id || 'title' : null
    if (!clicked(source, performance.now()) || state.page !== 'settings') return
    localStorage.developerSettings = 'true'
    openPane('developer')
    toast('Открыты настройки разработчика')
  })
}

function openPane(id) {
  state.settingsPane = id
  state.settingsQuery = ''
  render()
  content.scrollTop = 0
  content.querySelector('.subnav .chosen')?.focus({ preventScroll: true })
}

export function hideDeveloperSettings() {
  localStorage.removeItem('developerSettings')
  openPane('launcher')
  toast('Настройки разработчика скрыты')
}

const expanded = new Set()

export function settingsView(activate = () => {}) {
  const shell = node('div', '', 'prefs')
  const nav = node('div', '', 'subnav')
  const panels = node('div', '', 'panels')
  const input = node('input')
  input.type = 'search'
  input.placeholder = 'Поиск настроек'
  input.value = state.settingsQuery
  input.setAttribute('aria-label', input.placeholder)
  const search = node('label', '', 'settingsSearch')
  search.append(icon('search'), input)
  nav.append(node('h2', 'Настройки'), search)
  const empty = node('p', 'Нет подходящих настроек', 'settingsEmpty')
  empty.setAttribute('role', 'status')
  panels.append(empty)
  shell.append(nav, panels)
  content.append(shell)
  const groups = []

  function group(id, title, symbol, build, action) {
    const link = button(id === 'developer' ? 'Разработка' : title, () => {
      if (state.settingsPane === id && !state.settingsQuery) return
      state.settingsPane = id
      state.settingsQuery = input.value = ''
      filter()
      content.scrollTop = 0
    })
    link.prepend(icon(symbol))
    link.dataset.pane = id
    const pane = node('div', '', 'settingsPane')
    const head = node('div', '', 'paneTitle')
    head.append(node('h3', title))
    if (action) head.append(action)
    pane.id = 'settings-' + id
    link.setAttribute('aria-controls', pane.id)
    nav.append(link)
    pane.append(head)
    panels.append(pane)
    groups.push({ id, link, pane, title, build })
  }

  function filter() {
    const query = state.settingsQuery.trim().toLowerCase()
    let found = false
    for (const group of groups) {
      const { id, link, pane, title } = group
      const current = !query && id === state.settingsPane
      link.classList.toggle('chosen', current)
      if (current) activate(id)
      if (current) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
      // Clearing a search must restore collapsed sections in every pane it touched.
      if (!query && !current && !group.filtered) {
        pane.hidden = true
        continue
      }
      group.filtered = !!query
      if (group.build) {
        group.build(pane)
        group.build = null
      }
      const entire = title.toLowerCase().includes(query)
      let matched = false
      for (const block of pane.querySelectorAll(':scope > .block')) {
        const summary = block.querySelector(':scope > summary')
        const all = entire || summary?.textContent.toLowerCase().includes(query)
        let visible = false
        for (const row of block.children) {
          if (row === summary) continue
          row.hidden = !all && !row.textContent.toLowerCase().includes(query)
          if (!row.hidden) visible = true
        }
        block.hidden = !visible
        if (visible) matched = true
        if (summary) block.open = query ? visible : expanded.has(block.id)
      }
      pane.hidden = query ? !matched : !current
      if (!pane.hidden) found = true
    }
    empty.hidden = found
    highlightMatches(panels, query)
    if (document.body.classList.contains('winter')) syncSnow()
  }

  input.oninput = () => {
    state.settingsQuery = input.value
    filter()
    content.scrollTop = 0
  }
  return { group, filter }
}

export function card(pane, label, symbol, key) {
  const block = node(label ? 'details' : 'div', '', 'block')
  if (label) {
    block.id = key
    const summary = node('summary', label)
    summary.prepend(icon(symbol))
    summary.append(icon('chevron-down'))
    block.append(summary)
    block.ontoggle = () => {
      if (!block.isConnected || state.settingsQuery.trim()) return
      if (block.open) expanded.add(key)
      else expanded.delete(key)
    }
  }
  pane.append(block)
  return block
}

function highlightMatches(panels, query) {
  if (!window.Highlight || !CSS.highlights) return
  CSS.highlights.delete('match')
  if (!query) return
  const ranges = new Highlight()
  for (const el of panels.querySelectorAll('.pref b,.pref small,.themeCaption,.themeEditor>b,h3,summary')) {
    for (const text of el.childNodes) {
      if (text.nodeType !== Node.TEXT_NODE) continue
      const at = text.data.toLowerCase().indexOf(query)
      if (at < 0 || at + query.length > text.length) continue
      const r = new Range()
      r.setStart(text, at)
      r.setEnd(text, at + query.length)
      ranges.add(r)
    }
  }
  CSS.highlights.set('match', ranges)
}
