import { button, dialog, icon, node, popup } from '../core/dom.js'
import { num } from '../core/format.js'
import { state } from '../core/state.js'
import { storedArray } from '../core/storage.js'
import { dayAxis, hourly, hourRange, populationStats, populationSummary } from '../domain/population.js'

export function historyButton(item) {
  const open = button('', () => showHistory(item), 'serverHistory')
  open.setAttribute('aria-label', 'Онлайн за сегодня · ' + item.name)
  open.append(icon('chart-column'))
  open.onpointerenter = open.onfocus = () => {
    const samples = storedArray('population')
    const now = Date.now()
    const points = hourly(samples, item.id, now)
    open.dataset.tip = populationSummary(samples, item.id, now)
    if (points.some(value => value != null)) {
      open.dataset.graph = JSON.stringify(points)
      open.dataset.capacity = Math.max(1, item.max || 0, ...points)
    } else delete open.dataset.graph
  }
  return open
}

export function refreshHistory() {
  if (!dialog.open) return
  const panel = dialog.querySelector('.populationPanel')
  if (!panel) return
  const id = panel.dataset.server
  const item = state.servers.find(s => s.id === id)
  const now = Date.now()
  const current = new Date(now).getHours()
  const samples = storedArray('population')
  const points = hourly(samples, id, now)
  const stats = populationStats(samples, id, now)
  const scale = Math.max(1, item?.max || 0, ...points)
  const live = item?.online && !state.offline && state.lastRefresh >= new Date(now).setHours(0, 0, 0, 0)
  const values = [live ? item.players : null, stats?.average, stats?.peak]
  panel.querySelectorAll('strong').forEach((el, i) => {
    el.textContent = values[i] == null ? '—' : num(values[i])
  })
  const caption = panel.querySelector('.populationCaption')
  caption.dataset.hint = stats ? 'Средний онлайн по часам' : 'Сегодня ещё нет замеров'
  const columns = [...panel.querySelectorAll('.populationBars > span')]
  const active = columns.findIndex(el => el.tabIndex === 0)
  const tabStop = points[active] != null ? active : points.findLastIndex(value => value != null)
  for (const [i, column] of columns.entries()) {
    const value = points[i]
    column.classList.toggle('future', i > current)
    column.classList.toggle('currentHour', i === current)
    const label = i > current ? 'час ещё не наступил' : value == null ? 'нет данных' : num(value) + ' онлайн'
    column.setAttribute('aria-label', hourRange(i) + ' · ' + label)
    column.firstChild.hidden = value == null
    if (value == null) column.removeAttribute('tabindex')
    else {
      column.firstChild.style.height = Math.max(2, 100 * value / scale) + '%'
      column.tabIndex = i === tabStop ? 0 : -1
    }
  }
  const highlighted = columns.find(el => el.matches(':hover, :focus'))
  caption.textContent = highlighted?.getAttribute('aria-label') || caption.dataset.hint
}

function showHistory(item) {
  const panel = node('div', '', 'populationPanel')
  panel.dataset.server = item.id
  const metrics = node('div', '', 'populationMetrics')
  for (const label of ['Сейчас', 'В среднем', 'Пик']) {
    const field = node('div')
    field.append(node('span', label), node('strong'))
    metrics.append(field)
  }
  const graph = node('div', '', 'populationBars')
  const caption = node('div', '', 'populationCaption')
  const reset = () => { caption.textContent = caption.dataset.hint }
  for (let i = 0; i < 24; i++) {
    const column = node('span')
    column.append(node('span'))
    column.setAttribute('role', 'img')
    column.onpointerenter = column.onfocus = () => { caption.textContent = column.getAttribute('aria-label') }
    column.onblur = reset
    graph.append(column)
  }
  graph.onkeydown = event => {
    const measured = [...graph.querySelectorAll('[tabindex]')]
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
  graph.onpointerleave = reset
  const axis = node('div', '', 'populationAxis')
  for (const label of dayAxis) axis.append(node('span', label))
  panel.append(metrics, caption, graph, axis, node('small', 'Местное время. В расчёт входят только часы с замерами.'))
  popup(item.name + ' · онлайн за сегодня', [panel])
  // Roll over even if the server list is offline while the dialog is open.
  let timer
  function tick() {
    if (!panel.isConnected || !dialog.open) return
    refreshHistory()
    const next = new Date()
    next.setHours(next.getHours() + 1, 0, 0, 0)
    timer = setTimeout(tick, Math.max(1, +next - Date.now()))
  }
  tick()
  dialog.addEventListener('close', () => clearTimeout(timer), { once: true })
}
