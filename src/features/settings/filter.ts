import type { Block, Pane, SettingsModel } from './model'

// Only the selected pane is built at startup. A search may reveal rows across all panes.
export function match(block: Block, title: string, query: string, model: SettingsModel) {
  const includes = (text: string) => text.toLowerCase().includes(query)
  const entire = !query || includes(title) || !!(block.details && includes(block.details.title))
  const rows = block.rows.map(row => entire || includes(row.title) || includes(row.description)
    || row.controls.some(control => {
      if (control.kind === 'button') return includes(control.text)
      if (control.kind === 'tabs') return control.options.some(option => includes(option.label))
      return false
    }))
  let extra = entire
  if (!extra && block.extra === 'theme') {
    extra = model.theme.safeMode ? includes('Безопасный запуск Вернуть сохранённое оформление')
      : includes('Тема оформления') || model.theme.presets.some(item => includes(item.name))
  }
  if (!extra && block.extra === 'hardware') {
    const data = model.hardware().data
    extra = includes('Оценка оборудования Процессор Память Диск RAGE MP Требования Rockstar')
      || !!data && (includes(data.edition) || data.rows.some(row => includes(row.join(' '))) || includes(data.advice.join(' ')))
  }
  return { rows, visible: extra || rows.includes(true) }
}

export function search(groups: Pane[], query: string, model: SettingsModel) {
  return groups.map(group => {
    const blocks = group.blocks.map(block => ({ ...block, matches: match(block, group.title, query, model) }))
    return { ...group, blocks, visible: blocks.some(block => block.matches.visible) }
  })
}

export function highlight(panels: HTMLElement, query: string) {
  if (typeof Highlight === 'undefined' || !CSS.highlights) return
  CSS.highlights.delete('match')
  if (!query) return
  const ranges = new Highlight()
  for (const el of panels.querySelectorAll('.pref b,.pref small,.themeCaption,.themeEditor>b,.paneTitle h2,summary')) {
    for (const text of el.childNodes) {
      if (!(text instanceof Text)) continue
      const at = text.data.toLowerCase().indexOf(query)
      if (at < 0 || at + query.length > text.length) continue
      const range = new Range()
      range.setStart(text, at)
      range.setEnd(text, at + query.length)
      ranges.add(range)
    }
  }
  CSS.highlights.set('match', ranges)
}
