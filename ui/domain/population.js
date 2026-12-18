const hour = 3600000
const midnight = now => new Date(now).setHours(0, 0, 0, 0)
const hourLabel = index => String(index % 24).padStart(2, '0') + ':00'
export const dayAxis = [0, 6, 12, 18, 24].map(hourLabel)

export function hourRange(index) {
  return hourLabel(index) + ' – ' + hourLabel(index + 1)
}

export function sample(history, servers, now) {
  const bucket = Math.floor(now / 120000)
  // Keep the 15-minute comparison across midnight, and the full day when clocks go back.
  const oldest = Math.min(now - 24 * hour + 1, midnight(now))
  const previous = history.filter(
    (row) => row?.time >= oldest && Math.floor(row.time / 120000) < bucket,
  )
  const counts = Object.fromEntries(servers.filter((s) => s.online).map((s) => [s.id, s.players]))
  return [...previous, { time: now, counts }].slice(-750)
}

function* today(history, id, now) {
  const start = midnight(now)
  for (const row of history) {
    if (!Number.isFinite(row?.time) || row.time < start || row.time > now) continue
    const players = row.counts?.[id]
    if (Number.isFinite(players)) yield { time: row.time, players }
  }
}

export function hourly(history, id, now) {
  const hours = Array.from({ length: 24 }, () => [])
  for (const { time, players } of today(history, id, now))
    hours[new Date(time).getHours()].push(players)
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
export function populationStats(samples, id, now) {
  const values = Array.from(today(samples, id, now), row => row.players)
  if (!values.length) return null
  return {
    average: Math.round(values.reduce((sum, n) => sum + n, 0) / values.length),
    peak: Math.max(...values),
    count: values.length,
  }
}

export function populationSummary(samples, id, now) {
  const stats = populationStats(samples, id, now)
  if (!stats) return 'Сегодня ещё нет данных'
  return 'Сегодня · средний онлайн ' + stats.average + ' · пик ' + stats.peak + ' · замеров ' + stats.count
}

export function occupancy(item) {
  if (!item.online || !(item.max > 0) || !Number.isFinite(item.players)) return null
  const ratio = item.players / item.max
  return {
    remaining: Math.max(0, item.max - item.players),
    percent: Math.min(item.players < item.max ? 99 : 100, Math.round(100 * ratio)),
    level: ratio >= .95 ? 'bad' : ratio >= .8 ? 'warn' : 'good',
  }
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
