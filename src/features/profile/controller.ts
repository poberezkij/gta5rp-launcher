import type { Server } from '../servers/model.ts'
import { savePreference } from '../../core/storage.ts'
import { runtime } from '../../core/runtime.ts'
import { showDocuments } from '../legal/controller.ts'
import { byFavorite, moveFavorite } from '../../domain/population.ts'
import { content } from '../../core/dom.ts'
import { post } from '../../bridge/commands.ts'
import { current, preferredEdition } from '../../core/select.ts'
import { gameForServer } from '../../domain/launch.ts'
import { state } from '../../core/state.ts'
import { choose } from '../servers/controller.ts'
import { toggle, settings, render } from '../../core/navigation.ts'
import { serverCount, serverReading } from '../../domain/serverFreshness.ts'

export function showProfile() {
  const { previous, snapshot, checked } = serverReading(state)
  function describe(server: Server) {
    const online = previous ? serverCount(server, snapshot) + ' · ' + checked
      : server.online ? serverCount(server) + ' онлайн' : 'Офлайн'
    return { id: server.id, name: server.name, online, icon: server.icon ?? undefined }
  }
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
      content.querySelectorAll<HTMLButtonElement>('.favoriteLine .favoriteEntry')[position]?.focus({ preventScroll: true })
    },
  })
}
export function hideProfile() {
  runtime?.destroyProfile()
}
