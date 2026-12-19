export function portalMessage(issue) {
  switch (issue) {
    case 'network': return 'Не удалось обновить данные'
    case 'site': return 'Сайт GTA5RP недоступен'
    case 'format': return 'Формат данных GTA5RP изменился'
    default: return 'Нет свежих данных'
  }
}

// Retry failed reads independently. Any successful response (including a manual
// refresh) cancels that feed's timer. The regular server poll stays in place.
export function portalRetries(post) {
  const pending = new Map()
  const delays = [3000, 12000, 30000]
  return function observe(data) {
    const command = data.list || data.offline ? 'refresh'
      : data.project ? 'projects' : data.patches ? 'devRefresh' : ''
    if (!command) return
    const previous = pending.get(command)
    if (previous) clearTimeout(previous.timer)
    if (data.portalIssue !== 'network' || !(data.offline || data.unavailable)) {
      pending.delete(command)
      return
    }
    const attempt = previous?.attempt ?? 0
    if (attempt === delays.length) return
    const timer = setTimeout(() => post(command), delays[attempt])
    pending.set(command, { timer, attempt: attempt + 1 })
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
