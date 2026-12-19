import type { Server } from '../servers/model'
import { byFavorite, occupancy } from '../../../ui/domain/population.js'
import { runtime } from '../../../ui/core/runtime.js'
import { state } from '../../../ui/core/state.js'
import { clean, stamp } from '../../../ui/core/format.js'
import { navigate } from '../../../ui/core/navigation.js'
import { choose } from '../../../ui/screens/servers.js'
import { gameArticles } from '../../../ui/screens/updates.js'

export function updateSidebar(selected?: Server) {
  const item: { id: string; title: string; date: string; lines?: string[]; count?: number } | undefined = gameArticles()?.[0]
  runtime.homeUi.sidebar({
    rows: [...state.servers].sort(byFavorite(state.favorites)).map(server => ({
      ...server,
      favorite: state.favorites.has(server.id),
      selected: server.id === selected?.id,
      load: state.offline ? null : occupancy(server),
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
