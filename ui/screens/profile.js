import { storedArray } from '../core/storage.js'
import { $, button, content, heading, node } from '../core/dom.js'
import { post } from '../core/bridge.js'
import { current, direct, selectedGame } from '../core/select.js'
import { state } from '../core/state.js'
import { choose, serverBadge } from './servers.js'
import { toggle } from '../core/navigation.js'

import { sessionKey, timeSince, duration, saveSession } from '../domain/sessions.js'
function sessionPanel() {
  saveSession()
  const panel = node('div', '', 'sessions')
  panel.append(node('h3', 'Время в GTA V'))
  const now = new Date(),
    today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const monday = new Date(today)
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7))
  const history = storedArray(sessionKey)
  const stats = node('div', '', 'sessionStats')
  for (const [text, start] of [
    ['Сегодня', today],
    ['Эта неделя', monday],
    ['Этот месяц', new Date(now.getFullYear(), now.getMonth(), 1)],
  ]) {
    const stat = node('div')
    stat.append(node('small', text), node('b', duration(timeSince(history, +start, +now))))
    stats.append(stat)
  }
  panel.append(
    stats,
    node('small', 'Учитывается время работы GTA V при открытом лаунчере, включая режим в трее.'),
  )
  const recent = history.filter((s) => s.end > s.start).slice(0, 5)
  for (const s of recent) {
    const row = node('div', '', 'article')
    row.append(
      node(
        'span',
        new Date(s.start).toLocaleString('ru', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        }) +
          ' · ' +
          s.edition,
      ),
      node('small', duration(s.end - s.start)),
    )
    panel.append(row)
  }
  content.append(panel)
}
function showProfile() {
  content.append(heading('Локальный профиль', 'Кабинет GTA5RP ↗', () => post('profile')))
  const rows = [
    ['Сервер', current()?.name || '—'],
    ['Выбрана версия', selectedGame()?.edition || 'Не определена'],
    ['Состояние игры', state.runningEdition ? 'Запущена · ' + state.runningEdition : 'Не запущена'],
    ['Клиент GTA5RP', state.official ? 'Найден' : 'Не найден'],
    ['Запуск', direct() ? 'RAGE MP' : 'Официальный клиент'],
  ]
  for (const [key, value] of rows) {
    const row = node('div', '', 'article')
    row.append(node('span', key), node('small', value))
    content.append(row)
  }
  const last = state.servers.find((i) => i.id === localStorage.lastServer)
  if (last && direct()) {
    const again = button(
      'Снова играть · ' + last.name,
      () => {
        choose(last)
        $('play').click()
      },
      'again',
    )
    again.disabled = !!state.runningEdition || !!state.pendingServer || state.offline || !last.online
    content.append(again)
  }
  sessionPanel()
  content.append(heading('Избранное', 'Выбрать сервер', () => toggle(true)))
  const saved = state.servers.filter((s) => state.favorites.has(s.id))
  if (!saved.length)
    content.append(node('p', 'Нажмите звезду рядом с названием сервера, чтобы добавить его сюда.'))
  for (const item of saved) {
    const b = button(item.name, () => choose(item), 'article savedServer')
    b.prepend(serverBadge(item))
    content.append(b)
  }
}

export { showProfile }
