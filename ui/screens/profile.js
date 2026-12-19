import { comparePlaytime, playStreak } from '../domain/activityInsights.js'
import { backupButton } from './profileBackup.js'
import { accountPanel } from './account.js'
import { documentsButton } from './legal.js'
import { byFavorite, moveFavorite } from '../domain/population.js'
import { storedArray } from '../core/storage.js'
import { $, button, content, heading, node, icon, segments, popup, dialog } from '../core/dom.js'
import { post } from '../core/bridge.js'
import { current, direct, selectedGame } from '../core/select.js'
import { state } from '../core/state.js'
import { choose, serverBadge } from './servers.js'
import { toggle, settings, render } from '../core/navigation.js'
import { num } from '../core/format.js'
import {
  sessionKey,
  timeSince,
  duration,
  saveSession,
  recentSessions,
  activityDays,
  calendarMonth,
  totals,
  sessionsOn, weeklyProgress, serverStats,
} from '../domain/sessions.js'

const previousTotals = new Map()
function timeValue(key, value) {
  const before = previousTotals.get(key)
  previousTotals.set(key, value)
  const target = duration(value)
  const label = node('b', target)
  if (before == null || duration(before) === target || document.hidden || state.inTray ||
      document.body.classList.contains('still')) return label
  label.setAttribute('aria-label', target)
  const start = performance.now()
  function frame(t) {
    if (!label.isConnected) return
    const fraction = Math.min(1, Math.max(0, (t - start) / 280))
    label.textContent = fraction === 1 ? target : duration(Math.round(before + (value - before) * (1 - (1 - fraction) ** 3)))
    if (fraction < 1) requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  return label
}

let period = '7'
let viewedMonth
let visibleSessions = 5
function online(server) {
  if (state.offline || !server) return 'Нет данных'
  if (!server.online) return 'Офлайн'
  return num(server.players) + (server.max ? ' / ' + num(server.max) : '') + ' онлайн'
}
function section(title, glyph) {
  const panel = node('section', '', 'profilePanel')
  const head = node('div', '', 'profileHead')
  head.append(icon(glyph), node('h3', title))
  panel.append(head)
  return panel
}
function gamePanel() {
  const panel = section('Моя игра', 'gamepad-2')
  panel.classList.add('gamePanel')
  const edit = button('Настройки', settings)
  edit.prepend(icon('settings'))
  panel.firstChild.append(edit)
  const server = current()
  const pick = button('', () => toggle(true), 'profileServer')
  const identity = node('div')
  identity.append(
    node('small', 'Выбранный сервер'),
    node('b', server?.name || 'Выбрать сервер'),
    node('small', online(server)),
  )
  pick.append(server ? serverBadge(server) : icon('server'), identity, icon('chevron-right'))
  panel.append(pick)
  const status = state.runningEdition
    ? 'В игре · ' + state.runningEdition
    : state.pendingServer
      ? 'Запуск · ' + state.pendingServer
      : 'Не запущена'
  for (const [label, value] of [
    ['GTA V', status],
    ['Выбрана версия', selectedGame()?.edition || 'Не найдена'],
    ['Запуск', direct() ? 'RAGE MP' : 'Клиент GTA5RP'],
    ['Клиент GTA5RP', state.official ? 'Найден' : 'Не найден'],
  ]) {
    const row = node('div', '', 'gameFact')
    row.append(node('small', label), node('b', value))
    panel.append(row)
  }
  const last = state.servers.find((s) => s.id === localStorage.lastServer)
  if (last && direct() && !state.runningEdition && !state.pendingServer && !state.rageRunning) {
    const again = button(
      'Снова играть · ' + last.name,
      () => {
        choose(last)
        $('play').click()
      },
      'playAgain',
    )
    again.prepend(icon('play'))
    again.disabled = state.offline || !last.online
    panel.append(again)
  }
  return panel
}
function activity(history, now) {
  const panel = section('Время в GTA V', 'activity')
  panel.classList.add('activityPanel')
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const monday = new Date(today)
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7))
  const stats = node('div', '', 'profileStats')
  const before = comparePlaytime(history, now)
  for (const [label, start, previous, title] of [
    ['Сегодня', today],
    ['Эта неделя', monday, before.week, 'С понедельника до этого же времени на прошлой неделе'],
    ['Этот месяц', new Date(now.getFullYear(), now.getMonth(), 1), before.month,
      'С 1-го числа до этого же времени в прошлом месяце или до его конца'],
  ]) {
    const tile = node('div')
    const value = timeSince(history, +start, +now)
    tile.append(node('small', label), timeValue(label, value))
    const note = node('small', '', 'playCompare')
    if (previous == null) {
      note.textContent = 'Дней подряд · ' + playStreak(history, now)
      note.dataset.tip = 'Серия продолжается, если вы играли сегодня или вчера'
    } else {
      const diff = value - previous
      const delta = diff === 0 ? 'без изменений' : (diff > 0 ? '+' : '−') + duration(Math.abs(diff))
      note.textContent = 'Ранее · ' + duration(previous)
      note.dataset.tip = title + ' · ' + duration(previous) + '. Разница · ' + delta
    }
    tile.append(note)
    stats.append(tile)
  }
  const chart = node('div', '', 'activityChart')
  const controls = node('div', '', 'chartControls')
  const summary = node('b')
  const options = segments({ 7: 'Неделя', 14: '2 недели', month: 'Месяц' }, period, (value) => {
    period = value
    draw()
  })
  controls.append(summary, options)
  function draw() {
    const days = period === 'month' ? calendarMonth(history, now) : activityDays(history, now, Number(period))
    const peak = Math.max(60000, ...days.map((d) => d.ms))
    const total = days.reduce((sum, d) => sum + d.ms, 0)
    summary.textContent = total ? 'За период · ' + duration(total) : 'За этот период игр нет'
    for (const [i, option] of [...options.children].entries()) {
      const active = ['7', '14', 'month'][i] === period
      option.classList.toggle('chosen', active)
      option.setAttribute('aria-pressed', String(active))
    }
    chart.replaceChildren()
    for (const [i, { day, ms }] of days.entries()) {
      const col = node('div', '', 'dayColumn')
      const label = day.toLocaleDateString('ru', { day: 'numeric', month: 'long' })
      col.classList.toggle('today', +day === +today)
      col.classList.toggle('future', day > now)
      col.dataset.tip = day > now ? label : label + ' · ' + duration(ms)
      col.setAttribute('aria-label', col.dataset.tip)
      col.setAttribute('role', 'img')
      const plot = node('div')
      const bar = node('span')
      bar.style.height = ms ? 'max(4px,' + (100 * ms) / peak + '%)' : '0'
      plot.append(bar)
      const tick =
        period === '7'
          ? day.toLocaleDateString('ru', { weekday: 'short' })
          : period === '14' || (i % 5 === 0 && i < days.length - 3) || i === days.length - 1
            ? String(day.getDate())
            : ''
      col.append(plot, node('small', tick))
      chart.append(col)
    }
  }
  draw()
  panel.append(
    stats,
    controls,
    chart,
    node(
      'small',
      'Лаунчер учитывает время работы GTA V, в том числе когда свёрнут в трей.',
      'profileNote',
    ),
  )
  return panel
}
function recent(history) {
  const panel = section('Последние сессии', 'clock')
  panel.firstChild.append(backupButton())
  const rows = node('div')
  const more = button('', () => {
    visibleSessions = visibleSessions >= history.length ? 5 : visibleSessions + 15
    draw()
  })
  function draw() {
    more.textContent = visibleSessions >= history.length ? 'Свернуть' : 'Показать ещё · ' + (history.length - visibleSessions)
    more.setAttribute('aria-expanded', String(visibleSessions > 5))
    rows.replaceChildren()
    for (const s of history.slice(0, visibleSessions)) {
      const row = node('div', '', 'sessionLine')
      const date = new Date(s.start)
      const format = (time) =>
        new Date(time).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })
      row.append(
        node('b', date.toLocaleDateString('ru', { day: 'numeric', month: 'short' })),
        node('small', format(s.start) + ' – ' + format(s.end)),
        node('span', [s.edition, s.server].filter(Boolean).join(' · ')),
        node('b', duration(s.end - s.start)),
      )
      rows.append(row)
    }
  }
  more.className = 'sessionsMore'
  if (!history.length)
    panel.append(
      node('small', 'Здесь появятся сессии после первой игры с открытым лаунчером.', 'emptyProfile'),
    )
  draw()
  panel.append(rows)
  if (history.length > 5) panel.append(more)
  return panel
}
function favorites() {
  const panel = section('Избранное', 'star')
  panel.firstChild.append(button('Все серверы ›', () => toggle(true)))
  const saved = state.servers.filter((s) => state.favorites.has(s.id)).sort(byFavorite(state.favorites))
  if (!saved.length)
    panel.append(
      node(
        'small',
        state.favorites.size
          ? 'Ждём список серверов…'
          : 'Нажмите звезду рядом с сервером, чтобы он появился здесь.',
        'emptyProfile',
      ),
    )
  for (const [i, item] of saved.entries()) {
    const entry = button('', () => choose(item), 'favoriteEntry')
    const info = node('div')
    info.append(node('b', item.name), node('small', online(item)))
    entry.append(serverBadge(item), info, icon(item.id === current()?.id ? 'check' : 'chevron-right'))
    const line = node('div', '', 'favoriteLine')
    line.append(entry)
    if (saved.length > 1)
      for (const [delta, glyph, label] of [
        [-1, 'chevron-up', 'Поднять'],
        [1, 'chevron-down', 'Опустить'],
      ]) {
        const other = saved[i + delta]
        const move = button(
          '',
          () => {
            state.favorites = moveFavorite(state.favorites, item.id, other.id)
            localStorage.favorites = JSON.stringify([...state.favorites])
            render()
            content
              .querySelectorAll('.favoriteLine .favoriteEntry')
              [i + delta]?.focus({ preventScroll: true })
          },
          'moveFavorite',
        )
        move.setAttribute('aria-label', label + ' ' + item.name)
        move.disabled = !other
        move.append(icon(glyph))
        line.append(move)
      }
    panel.append(line)
  }
  return panel
}
function calendar(history, now) {
  const panel = section('Вся история', 'activity')
  const stats = node('div', '', 'profileStats')
  totals(history, +now).forEach((value, i) => {
    const tile = node('div')
    tile.append(node('small', ['Всего', 'В среднем за игру', 'Рекорд'][i]), timeValue('total' + i, value))
    stats.append(tile)
  })
  const first = new Date(now.getFullYear(), now.getMonth(), 1)
  const monthBar = node('div', '', 'monthBar')
  const title = node('b')
  title.setAttribute('aria-live', 'polite')
  const previous = button('', () => move(-1))
  const next = button('', () => move(1))
  previous.append(icon('chevron-left'))
  next.append(icon('chevron-right'))
  previous.setAttribute('aria-label', 'Предыдущий месяц')
  next.setAttribute('aria-label', 'Следующий месяц')
  const summary = node('small')
  monthBar.append(previous, title, next, summary)
  const grid = node('div', '', 'heat')
  grid.dataset.day = now.toDateString()
  function move(delta) {
    const month = viewedMonth || first
    const target = new Date(month.getFullYear(), month.getMonth() + delta, 1)
    if (target > first) return
    viewedMonth = +target === +first ? null : target
    draw()
    if (next.disabled && delta === 1) previous.focus({ preventScroll: true })
  }
  function draw() {
    const month = viewedMonth && viewedMonth < first ? viewedMonth : first
    const days = calendarMonth(history, now, month)
    const name = month.toLocaleDateString('ru', { month: 'long' })
    title.textContent = name[0].toUpperCase() + name.slice(1) + ' ' + month.getFullYear()
    summary.textContent = 'За месяц · ' + duration(days.reduce((sum, d) => sum + d.ms, 0))
    next.disabled = month === first
    grid.replaceChildren()
    for (const label of ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']) grid.append(node('small', label))
    for (const { day, ms } of days) {
      const cell = ms ? button('', () => showDay(history, day, ms)) : node('span')
      const date = day.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })
      if (day.getDate() === 1) cell.style.gridColumnStart = (day.getDay() + 6) % 7 + 1
      if (day.toDateString() === grid.dataset.day) cell.setAttribute('aria-current', 'date')
      cell.classList.toggle('future', day > now)
      cell.dataset.tip = day > now ? date : date + ' · ' + duration(ms)
      cell.setAttribute('aria-label', cell.dataset.tip)
      cell.append(node('b', day.getDate()))
      if (ms) {
        const level = Number(ms >= 1800000) + Number(ms >= 3600000) + Number(ms >= 10800000)
        cell.style.setProperty('--strength', [12, 19, 27, 38][level] + '%')
        cell.append(node('small', duration(ms)))
      }
      grid.append(cell)
    }
  }
  draw()
  panel.append(stats, monthBar, grid)
  return panel
}
let editionFilter = 'all'
function editProfile() {
  const box = node('form', '', 'personalForm')
  const name = node('input')
  name.maxLength = 28
  name.placeholder = 'Локальный профиль'
  name.value = localStorage.profileAlias || ''
  name.autocomplete = 'off'
  const goal = node('input')
  goal.type = 'number'
  goal.min = '1'
  goal.max = '168'
  goal.step = '1'
  goal.placeholder = 'Без цели'
  goal.value = localStorage.weeklyHours || ''
  for (const [text, control] of [['Имя в лаунчере', name], ['Цель на неделю, ч', goal]]) {
    const label = node('label', text)
    label.append(control)
    box.append(label)
  }
  const note = node('small', 'Имя и цель хранятся на этом ПК. Оставьте поле пустым, чтобы сбросить значение.')
  const actions = node('div', '', 'releaseActions')
  const cancel = button('Отмена', () => dialog.close())
  cancel.type = 'button'
  const submit = node('button', 'Сохранить', 'installRelease')
  submit.type = 'submit'
  actions.append(cancel, submit)
  box.append(note, actions)
  box.onsubmit = (e) => {
    e.preventDefault()
    const value = name.value.trim()
    if (value) localStorage.profileAlias = value
    else localStorage.removeItem('profileAlias')
    if (goal.value) localStorage.weeklyHours = String(Number(goal.value))
    else localStorage.removeItem('weeklyHours')
    dialog.close()
    render()
  }
  popup('Настроить профиль', [box])
  name.focus()
}

function goalPanel(history, now) {
  const goal = weeklyProgress(history, now, Number(localStorage.weeklyHours))
  if (!goal) return null
  const panel = button('', editProfile, 'personalGoal')
  const text = node('span', 'За неделю · ' + duration(goal.played) + ' из ' + localStorage.weeklyHours + ' ч')
  const status = node('b', goal.remaining ? 'Осталось ' + duration(goal.remaining) : 'Цель выполнена')
  const track = node('div', '', 'personalBar')
  const fill = node('div')
  fill.style.width = goal.percent + '%'
  track.append(fill)
  panel.append(text, status, track)
  panel.dataset.tip = 'Все серверы и версии GTA V · с понедельника'
  return panel
}

function showDay(history, day, ms) {
  const sessions = sessionsOn(history, day)
  const list = node('div', '', 'serviceList')
  const time = (t) => new Date(t).toLocaleTimeString('ru', {hour:'2-digit', minute:'2-digit'})
  for (const s of sessions) {
    const row = node('div', '', 'serviceRow')
    const label = node('div')
    label.append(node('b', [s.server,s.edition].filter(Boolean).join(' · ')),
      node('small', time(s.start) + ' – ' + (new Date(s.end).getDate() !== day.getDate() ? '24:00' : time(s.end))))
    row.append(label, node('b', duration(s.end - s.start)))
    list.append(row)
  }
  popup(day.toLocaleDateString('ru', { day:'numeric', month:'long', year:'numeric' }),
    [node('p', 'В игре · ' + duration(ms)), list])
}

function servers(history, now) {
  const panel = section('Запуски по серверам', 'server')
  const ranking = serverStats(history, +now)
  const total = ranking.reduce((sum, entry) => sum + entry.ms, 0)
  if (ranking.length) panel.append(node('small', 'Доля времени в сессиях с известным сервером', 'profileNote'))
  if (!ranking.length) panel.append(node('small',
    'После прямого запуска здесь появится время игры по выбранным серверам.', 'emptyProfile'))
  for (const {name, count, latest, ms} of ranking) {
    const row = node('div', '', 'serverRank')
    const caption = node('div', '', 'sessionByServer gameFact')
    const label = node('div')
    label.append(node('b', name), node('small', 'Запуск · ' +
      new Date(latest).toLocaleDateString('ru', {day:'numeric', month:'short'})))
    const stats = node('div')
    const share = 100 * ms / total
    stats.append(node('b', duration(ms) + ' · ' + (share < .5 ? '<1' : Math.round(share)) + '%'), node('small', count + ' × · в среднем ' + duration(ms/count)))
    caption.append(serverBadge({name}), label, stats)
    const track = node('div', '', 'personalBar')
    const fill = node('div')
    fill.style.width = share + '%'
    track.append(fill)
    row.append(caption, track)
    panel.append(row)
  }
  return panel
}
export function showProfile() {
  saveSession()
  const now = new Date()
  const hidden = localStorage.hideStats === 'true'
  const root = node('div', '', 'playerProfile')
  const head = heading((!hidden && localStorage.profileAlias) || 'Профиль', 'Кабинет GTA5RP ↗', () => post('profile'))
  const privacy = button(hidden ? 'Показать статистику' : 'Скрыть статистику', () => {
    localStorage.hideStats = String(!hidden)
    render()
    content.querySelector('.hideStats')?.focus({ preventScroll: true })
  }, 'hideStats')
  privacy.prepend(icon(hidden ? 'eye' : 'lock'))
  head.insertBefore(privacy, head.lastChild)
  head.insertBefore(documentsButton('privacy','Документы'),head.lastChild)
  if (hidden) {
    previousTotals.clear()
    const card = section('Статистика скрыта', 'lock')
    card.classList.add('statsHidden')
    card.append(node('small', 'Лаунчер продолжает учитывать время игры на этом ПК.'))
    root.append(head, accountPanel(), card)
    content.append(root)
    return
  }
  const all = recentSessions(storedArray(sessionKey), +now)
  const history = all.filter(s => editionFilter === 'all' || s.edition === editionFilter)
  const edit = button('Настроить', editProfile, 'personalEdit')
  edit.prepend(icon('settings'))
  head.insertBefore(edit,head.lastChild)
  const filters = segments({all:'Все версии', Legacy:'Legacy', Enhanced:'Enhanced'}, editionFilter, value => {
    editionFilter = value
    visibleSessions = 5
    render()
    content.querySelector('.profileFilters .chosen')?.focus({preventScroll:true})
  })
  filters.classList.add('profileFilters')
  filters.setAttribute('role','group')
  filters.setAttribute('aria-label','Статистика по версии GTA V')
  for (const b of filters.children) b.setAttribute('aria-pressed',String(b.classList.contains('chosen')))
  const timePanel = activity(history, now)
  timePanel.firstChild.append(filters)
  const goal = goalPanel(all, now)
  if (goal) timePanel.append(goal)
  const main = node('div', '', 'profileGrid')
  main.append(
    timePanel,
    gamePanel(),
    calendar(history, now),
    servers(history, now),
    recent(history),
    favorites(),
  )
  root.append(head, accountPanel(), main)
  content.append(root)
}
