import { savePreference } from '../core/storage.js'
import { runtime } from '../core/runtime.js'
import { showDocuments } from './legal.js'
import { byFavorite, moveFavorite } from '../domain/population.js'
import { content, icon } from '../core/dom.js'
import { post } from '../core/bridge.js'
import { current, preferredEdition, selectedGame } from '../core/select.js'
import { state } from '../core/state.js'
import { choose, serverBadge } from './servers.js'
import { toggle, settings, render } from '../core/navigation.js'
import { num } from '../core/format.js'

function online(server) {
  if (state.offline) return 'Нет данных'
  if (!server.online) return 'Офлайн'
  return num(server.players) + (server.max ? ' / ' + num(server.max) : '') + ' онлайн'
}
function describe(server) {
  return { id: server.id, name: server.name, online: online(server), badge: () => serverBadge(server) }
}

export function showProfile() {
  const server = current()
  const saved = state.servers.filter(s => state.favorites.has(s.id)).sort(byFavorite(state.favorites))
  runtime.renderProfile(content, {
    current: server && describe(server),
    favorites: saved.map(describe),
    waiting: state.favorites.size > 0,
    status: state.runningEdition ? 'Запущена · ' + state.runningEdition
      : state.pendingServer ? 'Запуск · ' + state.pendingServer : 'Не запущена',
    edition: selectedGame()?.edition || (preferredEdition() ? preferredEdition() + ' недоступна' : 'Не найдено'),
    rage: state.rage ? 'Установлен' : state.rageRepair ? 'Нужно восстановление' : 'Установка при запуске',
    icon,
    openSettings: settings,
    openServers: () => toggle(true),
    documents: () => showDocuments('privacy'),
    cabinet: () => post('profile'),
    select: id => {
      const item = state.servers.find(s => s.id === id)
      if (item) choose(item)
    },
    move: (id, adjacent) => {
      state.favorites = moveFavorite(state.favorites, id, adjacent)
      savePreference('favorites', JSON.stringify([...state.favorites]))
      render()
      const position = saved.findIndex(s => s.id === adjacent)
      content.querySelectorAll('.favoriteLine .favoriteEntry')[position]?.focus({ preventScroll: true })
    },
  })
}
export function hideProfile() {
  runtime?.destroyProfile()
}
