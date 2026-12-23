import type { Server } from '../servers/model'
import { byFavorite, occupancy } from '../../domain/population.ts'
import { hasFreshServers, serverCount } from '../../domain/serverFreshness.ts'
import { runtime } from '../../core/runtime.ts'
import { serverState } from '../servers/state.ts'
import { clean, stamp } from '../../core/format.ts'
import { choose } from '../servers/controller.ts'
import { blogHeading } from '../updates/archive.ts'
import { gameArticles, openGameUpdate } from '../updates/controller.ts'

export function updateSidebar(selected?: Server) {
  const item = gameArticles()?.[0]
  const fresh = hasFreshServers(serverState)
  runtime.homeUi.sidebar({
    rows: [...serverState.servers].sort(byFavorite(serverState.favorites)).map(server => ({
      ...server,
      favorite: serverState.favorites.has(server.id),
      selected: server.id === selected?.id,
      load: fresh ? occupancy(server) : null,
      previous: fresh ? undefined : serverCount(server, !!serverState.savedAt),
    })),
    choose(id: string) {
      const row = serverState.servers.find(s => s.id === id)
      if (row) choose(row)
    },
    latest: item && {
      title: blogHeading(clean(item.title)),
      date: (item.lines ? 'Dev Blog · ' : 'Новости · ') + stamp(item.date),
      caption: item.count ? item.count + ' изм.' : 'История обновлений',
      open: () => openGameUpdate(item.id),
    },
  })
}
