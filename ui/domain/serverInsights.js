// ICMP replies are ephemeral. No extra probes are sent for the statistics.
const replies = new Map()
export function measuredPing(state, server, now = Date.now()) {
  if (state.offline || !server?.online) return null
  const age = now - state.measuredAt[server.id]
  const ms = state.timings[server.id]
  return age >= 0 && age < 90_000 && Number.isFinite(ms) && ms >= 0 ? ms : null
}

export function recordPing(id, ms) {
  if (!Number.isFinite(ms) || ms < 0) return
  const samples = replies.get(id) || []
  samples.push(ms)
  if (samples.length > 20) samples.shift()
  replies.set(id, samples)
}
export function pingStats(id) {
  const values = replies.get(id)
  if (!values?.length) return null
  return {
    low: Math.min(...values), high: Math.max(...values), count: values.length,
    mean: Math.round(values.reduce((a, b) => a + b, 0) / values.length),
  }
}
export function pingSummary(id) {
  const s = pingStats(id)
  return s ? 'ICMP · мин. ' + s.low + ' · сред. ' + s.mean + ' · макс. ' + s.high + ' мс · замеров ' + s.count
    : 'Нет ответов ICMP'
}

// Average each local calendar day first so partial days do not bias busier weekdays.
export function weekdays(points, capacity) {
  const days = new Map()
  for (const p of points) {
    if (!Number.isFinite(p.time) || !Number.isInteger(p.players) || p.players < 0) continue
    const key = new Date(p.time).setHours(0, 0, 0, 0)
    const day = days.get(key) || { sum: 0, count: 0 }
    day.sum += p.players
    day.count++
    days.set(key, day)
  }
  const groups = Array.from({ length: 7 }, () => [])
  for (const [key, day] of days)
    groups[(new Date(key).getDay() + 6) % 7].push(day.sum / day.count)
  return groups.map(samples => {
    if (!samples.length || !(capacity > 0)) return null
    return Math.round(100 * samples.reduce((a, b) => a + b, 0) / samples.length / capacity)
  })
}

export function reached(item, target) {
  return !!item.online && Number.isInteger(item.players) && item.players >= 0 &&
    Number.isInteger(item.max) && Number.isSafeInteger(target) && target > 0 &&
    item.max - item.players >= target
}
