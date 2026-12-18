import { button, dialog, icon, node, popup, segments } from '../core/dom.js'
import { loadPopulation } from '../core/bridge.js'
import { num } from '../core/format.js'
import { state } from '../core/state.js'
import { storedArray } from '../core/storage.js'
import { hourly, populationSummary } from '../domain/population.js'
import { apiRange, chartSeries, periods } from '../domain/populationChart.js'
import { populationPlot } from './populationPlot.js'

export function historyButton(item) {
  const open = button('', () => showHistory(item), 'serverHistory')
  open.setAttribute('aria-label', 'График онлайна · ' + item.name)
  open.append(icon('chart-column'))
  open.onpointerenter = open.onfocus = () => {
    const samples = storedArray('population')
    const now = Date.now()
    const points = hourly(samples, item.id, now)
    open.dataset.tip = 'На этом ПК · ' + populationSummary(samples, item.id, now)
    if (points.some(value => value != null)) {
      open.dataset.graph = JSON.stringify(points)
      open.dataset.capacity = Math.max(1, item.max || 0, ...points)
    } else delete open.dataset.graph
  }
  return open
}

// Today and the rolling day share a request. Cache failures too, to avoid retry loops.
const history = new Map()
const ttl = 5 * 60000
function lookup(id, range) {
  const key = id + ':' + range
  const cached = history.get(key)
  if (cached && (cached.pending || Date.now() < cached.retryAt)) return cached
  const entry = { points: cached?.points || [] }
  history.set(key, entry)
  entry.pending = loadPopulation(id, range).then(data => {
    entry.points = Array.isArray(data) ? data : []
  }).catch(() => {
    entry.stale = true
  }).finally(() => {
    entry.retryAt = Date.now() + ttl
    entry.pending = null
    const panel = dialog.querySelector('.populationPanel')
    if (panel?.dataset.server === id && apiRange(panel.dataset.period) === range) refreshHistory()
  })
  return entry
}

export function refreshHistory() {
  if (dialog.open) dialog.querySelector('.populationPanel')?.refresh()
}

function showHistory(item) {
  const panel = node('div', '', 'populationPanel')
  panel.dataset.server = item.id
  panel.dataset.period = 'today'
  const controls = node('div', '', 'populationControls')
  const picker = segments(periods, 'today', period => {
    panel.dataset.period = period
    Object.keys(periods).forEach((key, i) => picker.children[i].classList.toggle('chosen', key === period))
    panel.refresh()
  })
  picker.setAttribute('aria-label', 'Период графика')
  const source = node('span')
  const save = button('Сохранить PNG', () => plot.save(item.name, source.textContent), 'savePlot')
  save.prepend(icon('download'))
  controls.append(picker, save)
  const metrics = node('div', '', 'populationMetrics')
  const values = ['Сейчас', 'В среднем', 'Пик'].map(label => {
    const field = node('div')
    const value = node('strong')
    field.append(node('span', label), value)
    metrics.append(field)
    return value
  })
  const caption = node('div', '', 'populationCaption')
  const plot = populationPlot(caption)
  const box = node('div', '', 'plotBox')
  const empty = node('span', '', 'emptyPlot')
  box.append(plot.canvas, empty)
  const foot = node('div', '', 'populationFoot')
  foot.append(source, node('span', 'Местное время'))
  panel.append(controls, metrics, caption, box, foot)

  let timer
  panel.refresh = () => {
    clearTimeout(timer)
    if (!panel.isConnected || !dialog.open) return
    const now = Date.now()
    const period = panel.dataset.period
    const current = state.servers.find(s => s.id === item.id)
    const range = apiRange(period)
    const paused = document.hidden || state.inTray
    const feed = paused && !window.orbitPreview
      ? history.get(item.id + ':' + range) || { points: [] }
      : lookup(item.id, range)
    const data = chartSeries(period, now, feed.points, storedArray('population'), item.id)
    const live = current?.online && !state.offline && state.lastRefresh >= new Date(now).setHours(0, 0, 0, 0)
    const readings = [live ? current.players : null, data.average, data.peak]
    values.forEach((value, i) => { value.textContent = readings[i] == null ? '—' : num(readings[i]) })
    panel.dataset.source = data.external ? 'masterlist' : 'local'
    source.textContent = data.external ? 'GTA Master List' + (feed.stale ? ' · сохранённые данные' : '')
      : feed.pending ? 'Загружаем историю GTA Master List…'
      : feed.stale ? 'GTA Master List недоступен · замеры на этом ПК' : 'Замеры на этом ПК'
    empty.hidden = !!data.points.length
    empty.textContent = feed.pending ? 'Загружаем график…' : 'За этот период пока нет замеров'
    save.disabled = !data.points.length || (!data.external && !!feed.pending)
    plot.update(data)
    // Keep an open chart current even when live player counts have not changed.
    const next = new Date(now)
    next.setHours(next.getHours() + 1, 0, 0, 0)
    const retry = !paused && feed.retryAt ? feed.retryAt - now : ttl
    timer = setTimeout(panel.refresh, Math.max(1, Math.min(+next - now, retry)))
  }
  popup(item.name + ' · Онлайн', [panel])
  panel.refresh()
  document.addEventListener('visibilitychange', panel.refresh)
  dialog.addEventListener('close', () => {
    document.removeEventListener('visibilitychange', panel.refresh)
    clearTimeout(timer)
    plot.dispose()
  }, { once: true })
}
