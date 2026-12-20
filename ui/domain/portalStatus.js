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
export function portalRetries(post, paused = () => false) {
  const pending = new Map()
  const delays = [3000, 12000, 30000]
  function request(command, entry) {
    if (paused() || entry.inFlight || pending.get(command) !== entry) return
    clearTimeout(entry.timer)
    entry.inFlight = true
    entry.attempt++
    const rejected = () => {
      if (pending.get(command) === entry && entry.inFlight) observe({ command, error: 'request' })
    }
    entry.timer = setTimeout(rejected, 30000)
    try { Promise.resolve(post(command)).catch(rejected) } catch { rejected() }
  }
  function observe(data) {
    const rejected = data.error && ['refresh','projects','devRefresh'].includes(data.command)
    const command = rejected ? data.command : data.list || data.offline ? 'refresh'
      : data.project ? 'projects' : data.patches ? 'devRefresh' : ''
    if (!command) return
    const previous = pending.get(command)
    if (previous) clearTimeout(previous.timer)
    if (!rejected && (data.portalIssue !== 'network' || !(data.offline || data.unavailable))) {
      pending.delete(command)
      return
    }
    const entry = { attempt: previous?.attempt ?? 0, inFlight: false }
    pending.set(command, entry)
    if (!paused() && entry.attempt < delays.length)
      entry.timer = setTimeout(() => request(command, entry), delays[entry.attempt])
  }
  observe.resume = () => {
    if (paused()) return
    for (const [command, entry] of pending) {
      if (entry.inFlight) continue
      entry.attempt = 0
      request(command, entry)
    }
  }
  observe.waitingForServers = () => pending.has('refresh')
  return observe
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
  if (Array.isArray(data.news)) state.news = data.news
  return true
}
