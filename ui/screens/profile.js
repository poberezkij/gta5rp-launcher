import { savePreference } from '../core/storage.js'
import { runtime } from '../core/runtime.js'
import { showDocuments } from './legal.js'
import { byFavorite, moveFavorite } from '../domain/population.js'
import { content } from '../core/dom.js'
import { post } from '../core/bridge.js'
import { current, preferredEdition } from '../core/select.js'
import { gameForServer } from '../domain/launch.ts'
import { state } from '../core/state.js'
import { choose } from './servers.js'
import { toggle, settings, render } from '../core/navigation.js'
import { num } from '../core/format.js'

function online(server) {
  if (state.offline) return 'Нет данных'
  if (!server.online) return 'Офлайн'
  return num(server.players) + (server.max ? ' / ' + num(server.max) : '') + ' онлайн'
}
function describe(server) {
  return { id: server.id, name: server.name, online: online(server), icon: server.icon }
}

export function showProfile() {
  const server = current()
  const preferred = preferredEdition()
  const saved = state.servers.filter(s => state.favorites.has(s.id)).sort(byFavorite(state.favorites))
  runtime.renderProfile(content, {
    current: server && describe(server),
    favorites: saved.map(describe),
    empty: !state.favorites.size ? 'empty' : state.offline ? 'offline' : state.servers.length ? 'missing' : 'loading',
    status: state.runningEdition ? 'Запущена · ' + state.runningEdition
      : state.pendingServer ? 'Запуск · ' + state.pendingServer : 'Не запущена',
    edition: !state.scanned ? 'Проверяем…' : gameForServer(state.games, preferred)?.edition || (preferred ? preferred + ' недоступна' : 'Не найдено'),
    rage: !state.scanned ? 'Проверяем…' : state.rage ? 'Установлен' : state.rageRepair ? 'Нужно восстановление' : 'Установка при запуске',
    retry: () => post('refresh'),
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
