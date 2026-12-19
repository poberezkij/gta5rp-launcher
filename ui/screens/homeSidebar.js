import { byFavorite, occupancy } from '../domain/population.js'
import { runtime } from '../core/runtime.js'
import { state } from '../core/state.js'
import { clean, stamp } from '../core/format.js'
import { navigate } from '../core/navigation.js'
import { choose } from './servers.js'
import { gameArticles } from './updates.js'

export function updateSidebar(selected) {
  const item = gameArticles()?.[0]
  runtime.homeUi.sidebar({
    rows: [...state.servers].sort(byFavorite(state.favorites)).map(server => ({
      ...server,
      favorite: state.favorites.has(server.id),
      selected: server.id === selected?.id,
      load: state.offline ? null : occupancy(server),
    })),
    choose(id) {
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
