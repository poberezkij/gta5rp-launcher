import type { Server } from '../servers/model'
import { byFavorite, occupancy } from '../../domain/population.ts'
import { hasFreshServers, serverCount } from '../../domain/serverFreshness.ts'
import { runtime } from '../../core/runtime.ts'
import { state } from '../../core/state.ts'
import { clean, stamp } from '../../core/format.ts'
import { choose } from '../servers/controller.ts'
import { gameArticles, openGameUpdate } from '../updates/controller.ts'

export function updateSidebar(selected?: Server) {
  const item = gameArticles()?.[0]
  const fresh = hasFreshServers(state)
  runtime.homeUi.sidebar({
    rows: [...state.servers].sort(byFavorite(state.favorites)).map(server => ({
      ...server,
      favorite: state.favorites.has(server.id),
      selected: server.id === selected?.id,
      load: fresh ? occupancy(server) : null,
      previous: fresh ? undefined : serverCount(server, !!state.savedAt),
    })),
    choose(id: string) {
      const row = state.servers.find(s => s.id === id)
      if (row) choose(row)
    },
    latest: item && {
      title: clean(item.title),
      date: (item.lines ? 'Dev Blog · ' : 'Новости · ') + stamp(item.date),
      caption: item.count ? item.count + ' изм.' : 'История обновлений',
      open: () => openGameUpdate(item.id),
    },
  })
}
