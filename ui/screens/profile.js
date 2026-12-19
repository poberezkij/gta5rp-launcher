import { accountPanel } from './account.js'
import { savePreference } from '../core/storage.js'
import { documentsButton } from './legal.js'
import { byFavorite, moveFavorite } from '../domain/population.js'
import { button, content, heading, node, icon } from '../core/dom.js'
import { post } from '../core/bridge.js'
import { current, preferredEdition, selectedGame } from '../core/select.js'
import { state } from '../core/state.js'
import { choose, serverBadge } from './servers.js'
import { toggle, settings, render } from '../core/navigation.js'
import { num } from '../core/format.js'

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
    ? 'Запущена · ' + state.runningEdition
    : state.pendingServer
      ? 'Запуск · ' + state.pendingServer
      : 'Не запущена'
  for (const [label, value] of [
    ['GTA V', status],
    ['Издание для запуска', selectedGame()?.edition || (preferredEdition() ? preferredEdition() + ' недоступна' : 'Не найдено')],
    ['RAGE MP', state.rage ? 'Установлен' : state.rageRepair ? 'Нужно восстановление' : 'Установка при запуске'],
  ]) {
    const row = node('div', '', 'gameFact')
    row.append(node('small', label), node('b', value))
    panel.append(row)
  }
  return panel
}

function favorites() {
  const panel = section('Избранное', 'star')
  panel.classList.add('favoritePanel')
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
            savePreference('favorites', JSON.stringify([...state.favorites]))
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
export function showProfile() {
  const root = node('div', '', 'playerProfile')
  const head = heading('Профиль', 'Кабинет GTA5RP ↗', () => post('profile'))
  head.insertBefore(documentsButton('privacy', 'Документы'), head.lastChild)
  const main = node('div', '', 'profileGrid')
  main.append(gamePanel(), favorites())
  root.append(head, accountPanel(), main)
  content.append(root)
}
