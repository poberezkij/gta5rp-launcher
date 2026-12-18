import { button, icon, node, popup } from '../core/dom.js'
import { num } from '../core/format.js'
import { hourly, populationStats, populationSummary } from '../domain/population.js'

const clock = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' })

export function historyButton(item, samples, now, live) {
  const points = hourly(samples, item.id, now)
  const scale = Math.max(1, item.max || 0, ...points)
  const open = button('', showHistory, 'serverHistory')
  open.setAttribute('aria-label', 'Онлайн за 24 часа · ' + item.name)
  open.append(icon('chart-column'))
  open.dataset.tip = populationSummary(samples, item.id, now)
  if (points.some(value => value != null)) {
    open.dataset.graph = JSON.stringify(points)
    open.dataset.capacity = scale
  }
  return open

  function showHistory() {
    const stats = populationStats(samples, item.id, now)
    const panel = node('div', '', 'populationPanel')
    const metrics = node('div', '', 'populationMetrics')
    for (const [label, value] of [
      ['Сейчас', live ? item.players : null],
      ['В среднем', stats?.average],
      ['Пик', stats?.peak],
    ]) {
      const field = node('div')
      field.append(node('span', label), node('strong', value == null ? '—' : num(value)))
      metrics.append(field)
    }
    const graph = node('div', '', 'populationBars')
    const caption = node('div', '', 'populationCaption')
    const hint = stats ? 'Средний онлайн по часам' : 'За последние сутки нет данных'
    caption.textContent = hint
    const time = i => clock.format(now - (24 - i) * 3600000)
    const measured = []
    for (const [i, value] of points.entries()) {
      const column = node('span')
      const detail = time(i) + ' – ' + time(i + 1) + ' · ' + (value == null ? 'нет данных' : num(value) + ' онлайн')
      column.onpointerenter = () => { caption.textContent = detail }
      if (value != null) {
        const bar = node('span')
        bar.style.height = Math.max(2, 100 * value / scale) + '%'
        column.append(bar)
        column.tabIndex = -1
        measured.push(column)
        column.setAttribute('role', 'img')
        column.setAttribute('aria-label', detail)
        column.onfocus = column.onpointerenter
        column.onblur = () => { caption.textContent = hint }
      }
      graph.append(column)
    }
    // Keep a single tab stop for the chart, even with 24 hours of history.
    if (measured.length) measured.at(-1).tabIndex = 0
    graph.onkeydown = event => {
      const index = measured.indexOf(event.target)
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
      if (!step || index < 0) return
      event.preventDefault()
      const next = measured[index + step]
      if (!next) return
      event.target.tabIndex = -1
      next.tabIndex = 0
      next.focus()
    }
    graph.onpointerleave = () => { caption.textContent = hint }
    const axis = node('div', '', 'populationAxis')
    for (const label of ['24 ч назад', '18 ч', '12 ч', '6 ч', 'Сейчас']) axis.append(node('span', label))
    panel.append(metrics, caption)
    if (stats) {
      panel.append(graph, axis)
      if (points.includes(null)) panel.append(node('small', 'Пропуски на графике означают, что в эти часы данных нет.'))
    }
    popup(item.name + ' · онлайн за 24 часа', [panel])
  }
}
