const hour = 3600000
export function sample(history, servers, now) {
  const bucket = Math.floor(now / 120000)
  const previous = history.filter(
    (row) => row?.time > now - 24 * hour && Math.floor(row.time / 120000) < bucket,
  )
  const counts = Object.fromEntries(servers.filter((s) => s.online).map((s) => [s.id, s.players]))
  return [...previous, { time: now, counts }].slice(-720)
}
export function hourly(history, id, now) {
  const hours = Array.from({ length: 24 }, () => [])
  for (const row of history) {
    const index = 23 - Math.floor((now - row.time) / hour)
    const players = row.counts?.[id]
    if (hours[index] && Number.isFinite(players)) hours[index].push(players)
  }
  return hours.map((values) =>
    values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null,
  )
}
export function free(s) {
  return s.online && s.max > 0 && s.players < s.max
}
export function elapsed(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000))
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

export function byFavorite(ids) {
  const ranks = new Map([...ids].map((id, i) => [id, i]))
  return (a, b) => (ranks.get(a.id) ?? ids.size) - (ranks.get(b.id) ?? ids.size)
}
export function moveFavorite(ids, id, other) {
  const order = [...ids]
  const i = order.indexOf(id),
    j = order.indexOf(other)
  if (i < 0 || j < 0) return ids
  ;[order[i], order[j]] = [order[j], order[i]]
  return new Set(order)
}
export function pingAge(timestamp, now) {
  if (!Number.isFinite(timestamp)) return 'Нет замера'
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000))
  return seconds < 60 ? seconds + ' с назад' : Math.floor(seconds / 60) + ' мин назад'
}
export function populationSummary(samples, id, now) {
  const values = samples
    .filter((row) => row?.time > now - 24 * hour && row.time <= now)
    .map((row) => row.counts?.[id])
    .filter(Number.isFinite)
  if (!values.length) return 'Нет данных за 24 часа'
  return (
    'За 24 ч · средний онлайн ' +
    Math.round(values.reduce((sum, n) => sum + n, 0) / values.length) +
    ' · пик ' +
    Math.max(...values) +
    ' · замеров ' +
    values.length
  )
}

export function recentChange(samples, id, players, now) {
  const cutoff = now - 15 * 60000
  const nearby = samples.filter(row => Number.isFinite(row?.counts?.[id]) &&
    Math.abs(row.time - cutoff) <= 120000)
  const closest = nearby.sort((a,b) => Math.abs(a.time - cutoff) - Math.abs(b.time - cutoff))[0]
  return closest && Number.isFinite(players) ? players - closest.counts[id] : null
}

export function reorder(ids, id, target) {
  const items = [...ids]
  const at = items.indexOf(id)
  const index = items.indexOf(target)
  if (index === at || index < 0 || at < 0) return ids
  items.splice(at, 1)
  items.splice(index, 0, id)
  return new Set(items)
}
