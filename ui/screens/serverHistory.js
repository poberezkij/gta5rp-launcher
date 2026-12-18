import { pingSummary, weekdays } from '../domain/serverInsights.js'
import { button, dialog, icon, node, popup, segments } from '../core/dom.js'
import { loadPopulation } from '../core/bridge.js'
import { num } from '../core/format.js'
import { state } from '../core/state.js'
import { storedArray } from '../core/storage.js'
import { hourly, populationSummary } from '../domain/population.js'
import { apiRange, chartSeries, periods } from '../domain/populationChart.js'
import { populationPlot } from './populationPlot.js'

export function lastSuccess() {
  const time = state.lastRefresh || storedArray('population').at(-1)?.time
  if (!Number.isFinite(time)) return state.offline ? 'Нет связи' : 'Обновляем…'
  const stamp = new Date(time).toLocaleTimeString('ru')
  const date = time < new Date().setHours(0, 0, 0, 0) ? new Date(time).toLocaleDateString('ru') + ' ' : ''
  return (state.offline ? 'Нет связи · данные на ' : 'Обновлено в ') + date + stamp
}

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
    if (panel?.includes(id) && apiRange(panel.dataset.period) === range) refreshHistory()
  })
  return entry
}

export function refreshHistory(pingId) {
  if (!dialog.open) return
  const panel = dialog.querySelector('.populationPanel')
  if (!pingId) panel?.refresh()
  else if (panel?.dataset.server === pingId) panel.querySelector('.pingSummary').textContent = pingSummary(pingId)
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
  const compare = node('div', '', 'compareServers')
  const chosen = new Map([[item.id, item]])
  const chips = new Map()
  panel.includes = id => chosen.has(id)
  for (const server of [item, ...state.servers.filter(s => s.id !== item.id)]) {
    const chip = button(server.name, () => {
      if (chosen.has(server.id)) chosen.delete(server.id)
      else if (chosen.size < 3) chosen.set(server.id, server)
      panel.refresh()
    })
    chip.prepend(node('i'))
    chips.set(server.id, chip)
    compare.append(chip)
  }
  const days = node('div', '', 'weekdaySummary')
  const stats = node('span', '', 'pingSummary')
  const updated = node('span')
  const status = node('div', '', 'populationFoot')
  status.append(stats, updated)
  const tip = node('span', 'Сравнить до трёх серверов · показатели для ' + item.name)
  panel.append(controls, tip, compare, metrics, caption, box, foot, days, status)

  let timer
  panel.refresh = () => {
    clearTimeout(timer)
    if (!panel.isConnected || !dialog.open) return
    const now = Date.now()
    const period = panel.dataset.period
    const current = state.servers.find(s => s.id === item.id)
    const range = apiRange(period)
    const paused = document.hidden || state.inTray
    const samples = storedArray('population')
    const style = getComputedStyle(panel)
    const palette = [style.getPropertyValue('--accent').trim(),
      document.body.classList.contains('light') ? '#006d78' : '#53d8da',
      document.body.classList.contains('light') ? '#8044c8' : '#c198ff']
    const lines = [...chosen.values()].map((server, i) => {
      const feed = paused && !window.orbitPreview
        ? history.get(server.id + ':' + range) || { points: [] }
        : lookup(server.id, range)
      const row = chartSeries(period, now, feed.points, samples, server.id)
      return { ...row, name: server.name, id: server.id, color: palette[i], feed }
    })
    for (const [id, chip] of chips) {
      const selected = lines.find(line => line.id === id)
      chip.disabled = id === item.id || (!selected && lines.length === 3)
      chip.setAttribute('aria-pressed', String(!!selected))
      chip.firstElementChild.style.background = selected?.color || ''
    }
    const data = lines[0]
    const live = current?.online && !state.offline && state.lastRefresh >= new Date(now).setHours(0, 0, 0, 0)
    const readings = [live ? current.players : null, data.average, data.peak]
    values.forEach((value, i) => { value.textContent = readings[i] == null ? '—' : num(readings[i]) })
    panel.dataset.source = data.external ? 'masterlist' : 'local'
    const loading = lines.some(line => line.feed.pending)
    const hasPoints = lines.some(line => line.points.length)
    const summary = lines.map(line => line.external
      ? 'GTA Master List' + (line.feed.stale ? ' · сохранено' : '')
      : line.feed.pending ? 'Загрузка…' : line.points.length ? 'Замеры на ПК' : 'Нет данных')
    source.textContent = new Set(summary).size === 1 ? summary[0]
      : summary.map((s, i) => lines[i].name + ' · ' + s).join('   /   ')
    empty.hidden = hasPoints
    empty.textContent = loading ? 'Загружаем график…' : 'За этот период пока нет замеров'
    save.disabled = !hasPoints || loading
    stats.textContent = pingSummary(item.id)
    updated.textContent = lastSuccess()
    days.hidden = !['7d', '30d'].includes(period) || !current?.max
    if (!days.hidden) {
      days.replaceChildren(node('span', 'Средняя заполненность ' + item.name + ' · от текущего лимита'))
      const labels = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
      weekdays(data.points, current.max).forEach((value, i) => {
        const cell = node('div', labels[i])
        cell.append(node('b', value == null ? '—' : value + '%'))
        cell.style.setProperty('--level', Math.min(100, value ?? 0) + '%')
        days.append(cell)
      })
    }
    plot.update(lines)

    // Keep an open chart current even when live player counts have not changed.
    const next = new Date(now)
    next.setHours(next.getHours() + 1, 0, 0, 0)
    const retry = paused ? ttl : Math.min(...lines.map(({feed}) => feed.pending || !feed.retryAt ? ttl : feed.retryAt - now))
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
