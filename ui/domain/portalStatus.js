export function portalMessage(issue) {
  switch (issue) {
    case 'network': return 'Нет связи с GTA5RP'
    case 'site': return 'Сайт GTA5RP недоступен'
    case 'format': return 'Формат данных GTA5RP изменился'
    default: return 'Нет свежих данных'
  }
}

// A snapshot is only for display. It never counts as a poll or triggers a slot notification.
export function serverStatus(state, data, now = Date.now()) {
  if (data.offline) {
    state.offline = true
    state.serverIssue = data.portalIssue
    if (!state.servers.length && data.snapshot?.rows?.length) {
      state.servers = data.snapshot.rows.map(({ id, name, players, max }) => ({
        id, name, players, max, online: false,
      }))
      state.savedAt = data.snapshot.time
    }
    return false
  }
  state.offline = false
  state.serverIssue = ''
  state.savedAt = 0
  state.lastRefresh = now
  state.servers = data.list
  state.news = data.news
  return true
}
