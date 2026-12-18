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
