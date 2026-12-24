import { serverRefresh } from '../../app/manualRefresh.ts'
import type { Server } from '../servers/model.ts'
import { runtime } from '../../core/runtime.ts'
import { showDocuments } from '../legal/controller.ts'
import { byFavorite } from '../../domain/population.ts'
import { content } from '../../core/dom.ts'
import { post } from '../../bridge/commands.ts'
import { current, preferredEdition } from '../launch/select.ts'
import { gameForServer } from '../../domain/launch.ts'
import { serverState, swapFavorites } from '../servers/state.ts'
import { launch } from '../launch/session.ts'
import { choose } from '../servers/controller.ts'
import { toggle, settings, render } from '../../core/navigation.ts'
import { serverCount, serverReading } from '../../domain/serverFreshness.ts'

export function showProfile() {
  const { previous, snapshot, checked } = serverReading(serverState)
  function describe(server: Server) {
    const online = previous ? serverCount(server, snapshot) + ' · ' + checked
      : server.online ? serverCount(server) + ' онлайн' : 'Офлайн'
    return { id: server.id, name: server.name, online, icon: server.icon ?? undefined }
  }
  const server = current()
  const preferred = preferredEdition()
  const saved = serverState.servers.filter(s => serverState.favorites.has(s.id)).sort(byFavorite(serverState.favorites))
  runtime.renderProfile(content, {
    current: server && describe(server),
    favorites: saved.map(describe),
    empty: !serverState.favorites.size ? 'empty' : serverState.offline ? 'offline' : serverState.servers.length ? 'missing' : 'loading',
    status: launch.runningEdition ? 'Запущена · ' + launch.runningEdition
      : launch.pendingServer ? 'Запуск · ' + launch.pendingServer : 'Не запущена',
    edition: !launch.scanned ? 'Проверяем…' : gameForServer(launch.games, preferred)?.edition || (preferred ? preferred + ' недоступна' : 'Не найдено'),
    rage: !launch.scanned ? 'Проверяем…' : launch.rage ? 'Установлен' : launch.rageRepair ? 'Нужно восстановление' : 'Установка при запуске',
    retry: serverRefresh.start,
    openSettings: settings,
    openServers: () => toggle(true),
    documents: () => showDocuments('privacy'),
    cabinet: () => post('profile'),
    select: id => {
      const item = serverState.servers.find(s => s.id === id)
      if (item) choose(item)
    },
    move: (id, adjacent) => {
      swapFavorites(id, adjacent)
      render()
      const position = saved.findIndex(s => s.id === adjacent)
      content.querySelectorAll<HTMLButtonElement>('.favoriteLine .favoriteEntry')[position]?.focus({ preventScroll: true })
    },
  })
}
export function hideProfile() {
  runtime?.destroyProfile()
}
