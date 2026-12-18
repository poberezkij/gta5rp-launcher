import { profilePrivacy } from './legal.js'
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

let period = 7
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
  for (const [label, start] of [
    ['Сегодня', today],
    ['Эта неделя', monday],
    ['Этот месяц', new Date(now.getFullYear(), now.getMonth(), 1)],
  ]) {
    const tile = node('div')
    tile.append(node('small', label), timeValue(label, timeSince(history, +start, +now)))
    stats.append(tile)
  }
  const chart = node('div', '', 'activityChart')
  const controls = node('div', '', 'chartControls')
  const summary = node('b')
  const options = segments({ 7: 'Неделя', 14: '2 недели', 30: '30 дней' }, String(period), (value) => {
    period = Number(value)
    draw()
  })
  controls.append(summary, options)
  function draw() {
    const days = activityDays(history, now, period)
    const peak = Math.max(60000, ...days.map((d) => d.ms))
    const total = days.reduce((sum, d) => sum + d.ms, 0)
    summary.textContent = total ? 'За период · ' + duration(total) : 'За этот период игр нет'
    for (const [i, option] of [...options.children].entries()) {
      const active = [7, 14, 30][i] === period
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
        period === 7
          ? day.toLocaleDateString('ru', { weekday: 'short' })
          : period === 14 || i % 5 === 0 || i === period - 1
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
  const grid = node('div', '', 'heat')
  grid.dataset.day = now.toDateString()
  const count = 25 * 7 + ((now.getDay() + 6) % 7) + 1
  for (const { day, ms } of activityDays(history, now, count)) {
    const cell = ms ? button('', () => showDay(history, day, ms)) : node('span')
    cell.dataset.tip =
      day.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' }) +
      ' · ' +
      duration(ms)
    cell.setAttribute('aria-label', cell.dataset.tip)
    if (!ms) cell.setAttribute('role', 'img')
    if (ms)
      cell.style.setProperty(
        '--strength',
        [30, 52, 74, 100][Number(ms >= 1800000) + Number(ms >= 3600000) + Number(ms >= 10800000)] + '%',
      )
    grid.append(cell)
  }
  panel.append(stats, node('small', '26 недель · выберите цветной день, чтобы посмотреть сессии'), grid)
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
  if (!ranking.length) panel.append(node('small',
    'После прямого запуска здесь появится время игры по выбранным серверам.', 'emptyProfile'))
  for (const {name, count, latest, ms} of ranking) {
    const row = node('div', '', 'serverRank')
    const caption = node('div', '', 'sessionByServer gameFact')
    const label = node('div')
    label.append(node('b', name), node('small', 'Запуск · ' +
      new Date(latest).toLocaleDateString('ru', {day:'numeric', month:'short'})))
    const stats = node('div')
    stats.append(node('b', duration(ms)), node('small', count + ' × · в среднем ' + duration(ms/count)))
    caption.append(serverBadge({name}), label, stats)
    const track = node('div', '', 'personalBar')
    const fill = node('div')
    fill.style.width = (100 * ms / ranking[0].ms) + '%'
    track.append(fill)
    row.append(caption, track)
    panel.append(row)
  }
  return panel
}
export function showProfile() {
  saveSession()
  const now = new Date()
  const all = recentSessions(storedArray(sessionKey), +now)
  const history = all.filter(s => editionFilter === 'all' || s.edition === editionFilter)
  const root = node('div', '', 'playerProfile')
  const head = heading(localStorage.profileAlias || 'Локальный профиль', 'Кабинет GTA5RP ↗', () => post('profile'))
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
  root.append(head, profilePrivacy(), main)
  content.append(root)
}
