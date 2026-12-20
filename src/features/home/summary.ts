import type { Server } from '../servers/model'
import { byFavorite, occupancy } from '../../../ui/domain/population.ts'
import { hasFreshServers, serverCount } from '../../../ui/domain/serverFreshness.ts'
import { runtime } from '../../../ui/core/runtime.ts'
import { state } from '../../../ui/core/state.ts'
import { clean, stamp } from '../../../ui/core/format.ts'
import { navigate } from '../../../ui/core/navigation.ts'
import { choose } from '../../../ui/screens/servers.ts'
import { gameArticles } from '../../../ui/screens/updates.ts'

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
      open() {
        state.archiveYear = ''
        state.archivePage = 0
        state.updatesTab = 'game'
        if (item.lines) state.expanded.set(item.id, true)
        navigate('updates')
      },
    },
  })
}
