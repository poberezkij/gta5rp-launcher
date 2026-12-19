import { portalMessage } from '../domain/portalStatus.js'
import { attempts, recordUpdate, resultNames } from '../domain/updateHistory.js'
import { button, dialog, icon, node, popup } from '../core/dom.js'
import { preferredEdition, selectedGame } from '../core/select.js'
import { state } from '../core/state.js'
import { assess } from '../domain/hardware.js'
import { post } from '../core/bridge.js'
import { savePreference, storedArray } from '../core/storage.js'
import { updateNote } from './releases.js'

function gauge(label, percent, info, color) {
  const wrap = node('div', '', 'meter'),
    chart = node('div', '', 'gauge')
  const value = Number.isFinite(percent) ? Math.min(100, Math.max(0, Math.round(percent))) : null
  chart.style.setProperty('--tone', value >= 90 ? '#f3a650' : color)
  chart.style.setProperty('--remaining', String(100 - (value ?? 0)))
  chart.innerHTML =
    '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="27"/><circle cx="32" cy="32" r="27" pathLength="100"/></svg>'
  chart.append(node('b', value === null ? '—' : value + '%'))
  const details = node('div')
  details.append(node('b', label), node('small', info))
  wrap.append(chart, details)
  return wrap
}
function diagnostics(edition = selectedGame()?.edition || preferredEdition() || 'Legacy') {
  const wrap = node('div', '', 'diagnostics')
  if (!state.hardware.volumes) {
    wrap.append(node('small', 'Проверяем оборудование…'))
    return wrap
  }
  const installed = state.hardware.games.some((g) => g.edition === edition)
  const { rows, tier, disk, advice } = assess(state.hardware, edition, installed)
  const titles = [
    'Ниже минимальных требований',
    'ПК соответствует минимальным требованиям',
    'ПК соответствует рекомендуемым требованиям',
  ]
  const head = node('div', '', 'pcHead'),
    text = node('div')
  wrap.dataset.level = tier
  text.append(
    node('small', 'GTA V ' + edition + '  ·  Оценка оборудования'),
    node('b', titles[tier] || 'Нужна дополнительная проверка', 'verdict'),
  )
  const refresh = button('Обновить', () => {
    refresh.disabled = true
    refresh.lastChild.textContent = 'Проверяем…'
    post('system').finally(() => {
      refresh.disabled = false
      refresh.lastChild.textContent = 'Обновить'
    })
  })
  refresh.prepend(icon('refresh-cw'))
  head.append(icon(tier > 0 ? 'circle-check' : 'circle-alert'), text, refresh)
  const metrics = node('div', '', 'meters')
  const gb = (n) => n.toLocaleString('ru', { maximumFractionDigits: 1 })
  metrics.append(
    gauge('Процессор', state.hardware.usage, 'Текущая нагрузка', '#ff984f'),
    gauge(
      'Память',
      state.hardware.usable ? 100 * (1 - state.hardware.available / state.hardware.usable) : null,
      state.hardware.usable ? 'Свободно ' + gb(state.hardware.available) + ' ГБ' : 'Нет данных',
      '#a693ff',
    ),
    gauge(
      'Диск ' + (disk?.drive || ''),
      disk?.total ? 100 * (1 - disk.free / disk.total) : null,
      disk ? 'Свободно ' + gb(disk.free) + ' ГБ' : 'Нет данных',
      '#54cbb0',
    ),
  )
  const specs = node('div', '', 'specs')
  for (const [glyph, name, value, level, target] of rows) {
    const line = node('div', '', 'spec')
    const grade = node('span', ['Ниже минимума', 'Минимум', 'Рекоменд.'][level] || 'Уточнить', 'grade')
    grade.dataset.level = level
    const label = node('div', '', 'specLabel')
    label.append(icon(glyph), node('span', name))
    const model = node('b', value || 'Нет данных')
    line.append(label, model, node('small', target), grade)
    specs.append(line)
  }
  const tip = node('div', '', 'pcAdvice')
  const link = button('Требования Rockstar', () => post('requirements'))
  link.append(icon('external-link'))
  const subtitle = node('div', '', 'pcFoot')
  subtitle.append(
    node('small', 'Оценка по моделям компонентов. Загрузка на диаграммах не влияет на уровень.'),
    link,
  )
  tip.append(icon('circle-alert'), node('div', advice.join(' ')))
  const labels = node('div', '', 'spec labels')
  labels.append(
    ...['Компонент', 'Ваш компьютер', 'Рекомендовано', 'Уровень'].map((v) => node('small', v)),
  )
  const status = node('div', '', 'pcStatus')
  for (const [title, ok] of [
    ['GTA V ' + edition, installed],
    ['RAGE MP', !!state.hardware.ragePath],
  ]) {
    const item = node('span', title)
    item.prepend(icon(ok ? 'circle-check' : 'circle-alert'))
    item.classList.toggle('missing', !ok)
    item.append(node('small', ok ? 'Установлено' : 'Не найдено'))
    status.append(item)
  }
  wrap.append(head, status, metrics, labels, specs, tip, subtitle)
  return wrap
}
function journal(area, message, eventId) {
  const now = Date.now(),
    log = storedArray('journal').filter((x) => x?.at && typeof x.message === 'string')
  if (!eventId && log[0]?.message === message && now - log[0].at < 60000) return
  log.unshift({ area, at: now, version: state.version, eventId, message: String(message).slice(0, 350) })
  savePreference('journal', JSON.stringify(log.slice(0, 40)))
}
function showJournal() {
  const report = [
    'GTA5RP Launcher ' + state.version + ' · Windows x64',
    'GTA V · ' + (state.games.map((g) => g.edition).join(', ') || 'не найдена'),
    'RAGE MP · ' + (state.rage ? 'найден' : 'не найден'),
    'Серверы · ' + (state.offline ? portalMessage(state.serverIssue) : state.servers.length),
    (state.releaseSource || 'Обновления') + ' · ' + updateNote(),
    '',
    ...storedArray('journal')
      .filter((x) => x?.at && x.message)
      .map((x) => new Date(x.at).toLocaleString('ru') + ' · ' + x.area +
          (x.version ? ' · ' + x.version : '') + '\n' + x.message +
          (x.eventId ? '\nID отчёта Sentry · ' + x.eventId : '')),
  ]
  const area = node('textarea', '', 'logText')
  area.readOnly = true
  area.setAttribute('aria-label', 'Диагностика')
  area.value = report.join('\n').replace(/[a-z]:[\\/][^\n]*/gi, '[локальный путь]')
  const copy = button('Скопировать отчёт', async () => {
    area.select()
    try {
      await navigator.clipboard.writeText(area.value)
      copy.textContent = 'Скопировано'
    } catch {
      copy.textContent = document.execCommand('copy') ? 'Скопировано' : 'Нажмите Ctrl+C'
    }
  })
  popup('Журнал диагностики', [
    area,
    copy,
    button('Очистить журнал', () => {
      localStorage.removeItem('journal')
      dialog.close()
      showJournal()
    }),
  ])
}

export { diagnostics, journal, showJournal }

export function rememberVersion(version) {
  if (window.orbitPreview || !/^\d+\.\d+\.\d+$/.test(version)) return
  recordUpdate(localStorage, version, 'startup')
  const history = storedArray('localVersions')
  if (history[0]?.version === version) return
  history.unshift({ version, at: Date.now() })
  try { localStorage.localVersions = JSON.stringify(history.slice(0, 30)) } catch {}
}

function statusRow(title, status) {
  const row = node('div', '', 'serviceRow')
  row.append(node('b', title), node('small', status))
  return row
}

export function versionHistory() {
  const items = storedArray('localVersions').filter((x) => x?.version && Number.isFinite(x.at))
  const list = node('div', '', 'serviceList')
  for (const [i, item] of items.entries()) {
    const row = statusRow(item.version + (i ? '' : ' · Текущая'), new Date(item.at).toLocaleString('ru'))
    list.append(row)
  }
  const results = attempts(localStorage)
  const panels = []
  if (results.length) {
    const log = node('div', '', 'serviceList')
    for (const item of results)
      log.append(statusRow(item.version + ' · ' + resultNames[item.result], new Date(item.at).toLocaleString('ru')))
    panels.push(node('b', 'Обновления'), log)
  }
  popup('История версий', [...panels, node('b', 'Первый запуск на этом ПК'), list])
}

const probes = { refresh: 'Серверы GTA5RP', projects: 'Новости', devRefresh: 'Dev Blog', history: 'Обновления лаунчера' }
let activeCheck
export function observeService(d) {
  if (!activeCheck) return
  if (d.list || d.offline) activeCheck('refresh', !d.offline && d.list?.length > 0)
  if (d.project) activeCheck('projects', !d.unavailable && d.project.length > 0)
  if (d.patches) activeCheck('devRefresh', !d.unavailable && d.patches.length > 0)
  if (d.history || d.releaseError) activeCheck('history', !d.releaseError)
}

export function showServices() {
  const list = node('div', '', 'serviceList')
  const rows = new Map()
  for (const [key, name] of Object.entries(probes)) {
    const row = statusRow(name, 'Проверяем…')
    list.append(row)
    rows.set(key, row)
  }
  const retry = button('Проверить ещё раз', () => { if (!retry.disabled) showServices() })
  retry.disabled = true
  popup('Связь с сервисами', [node('p', 'Проверяем доступность источников данных лаунчера. Вход в игру не требуется.'), list, retry])
  const finish = (key, ok) => {
    const row = rows.get(key)
    if (!row) return
    row.dataset.ok = String(ok)
    row.lastChild.textContent = ok ? 'Доступно' : 'Нет ответа'
    rows.delete(key)
    if (!rows.size) { retry.disabled = false; stop() }
  }
  const timeout = setTimeout(() => { for (const key of rows.keys()) finish(key, false) }, 20000)
  function stop() {
    clearTimeout(timeout)
    if (activeCheck === finish) activeCheck = null
    dialog.removeEventListener('close', stop)
  }
  activeCheck = finish
  dialog.addEventListener('close', stop)
  for (const key of rows.keys()) post(key)
}
