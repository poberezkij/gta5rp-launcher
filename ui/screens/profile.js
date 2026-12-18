import { profilePrivacy } from './legal.js'
import { byFavorite, moveFavorite } from '../domain/population.js'
import { storedArray } from '../core/storage.js'
import { $, button, content, heading, node, icon, segments } from '../core/dom.js'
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
} from '../domain/sessions.js'

let period = 7
let expanded = false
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
    tile.append(node('small', label), node('b', duration(timeSince(history, +start, +now))))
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
    expanded = !expanded
    draw()
  })
  function draw() {
    more.textContent = expanded ? 'Свернуть' : 'Показать ещё'
    more.setAttribute('aria-expanded', String(expanded))
    rows.replaceChildren()
    for (const s of history.slice(0, expanded ? 30 : 5)) {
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
  if (history.length > 5) panel.firstChild.append(more)
  if (!history.length)
    panel.append(
      node('small', 'Здесь появятся сессии после первой игры с открытым лаунчером.', 'emptyProfile'),
    )
  draw()
  panel.append(rows)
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
    tile.append(node('small', ['Всего', 'В среднем за игру', 'Рекорд'][i]), node('b', duration(value)))
    stats.append(tile)
  })
  const grid = node('div', '', 'heat')
  grid.dataset.day = now.toDateString()
  const count = 25 * 7 + ((now.getDay() + 6) % 7) + 1
  for (const { day, ms } of activityDays(history, now, count)) {
    const cell = node('span')
    cell.dataset.tip =
      day.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' }) +
      ' · ' +
      duration(ms)
    cell.setAttribute('aria-label', cell.dataset.tip)
    cell.setAttribute('role', 'img')
    if (ms)
      cell.style.setProperty(
        '--strength',
        [30, 52, 74, 100][Number(ms >= 1800000) + Number(ms >= 3600000) + Number(ms >= 10800000)] + '%',
      )
    grid.append(cell)
  }
  panel.append(stats, node('small', '26 недель · чем ярче день, тем больше времени в игре'), grid)
  return panel
}
function servers(history, now) {
  const panel = section('Запуски по серверам', 'server')
  const names = new Set(history.map((s) => s.server).filter(Boolean))
  if (!names.size)
    panel.append(
      node(
        'small',
        'После прямого запуска здесь появится время игры по выбранным серверам.',
        'emptyProfile',
      ),
    )
  for (const name of names) {
    const row = node('div', '', 'gameFact')
    const games = history.filter((s) => s.server === name)
    const total = timeSince(games, 0, +now)
    const label = node('div')
    label.append(
      node('b', name),
      node(
        'small',
        'Последний вход · ' +
          new Date(games[0].start).toLocaleDateString('ru', { day: 'numeric', month: 'short' }),
      ),
    )
    const stats = node('div')
    stats.append(
      node('b', duration(total)),
      node('small', games.length + ' × · в среднем ' + duration(total / games.length)),
    )
    row.classList.add('sessionByServer')
    row.append(label, stats)
    panel.append(row)
  }
  return panel
}
export function showProfile() {
  saveSession()
  const now = new Date()
  const history = recentSessions(storedArray(sessionKey), +now)
  const root = node('div', '', 'playerProfile')
  const head = heading('Локальный профиль', 'Кабинет GTA5RP ↗', () => post('profile'))
  const main = node('div', '', 'profileGrid')
  main.append(
    activity(history, now),
    gamePanel(),
    calendar(history, now),
    servers(history, now),
    recent(history),
    favorites(),
  )
  root.append(head, profilePrivacy(), main)
  content.append(root)
}
