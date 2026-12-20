import type { Sample } from '../../src/bridge/ipc.ts'
import type { Server } from '../../src/features/servers/model.ts'

interface PingState {
  offline: boolean
  measuredAt: Record<string, number>
  timings: Record<string, number | null>
}

// ICMP replies are ephemeral. No extra probes are sent for the statistics.
const replies = new Map<string, number[]>()
export function measuredPing(state: PingState, server?: Pick<Server, 'id' | 'online'>, now = Date.now()) {
  if (state.offline || !server?.online) return null
  const measured = state.measuredAt[server.id]
  if (measured === undefined) return null
  const age = now - measured
  const ms = state.timings[server.id]
  return age >= 0 && age < 90_000 && ms != null && Number.isFinite(ms) && ms >= 0 ? ms : null
}

export function recordPing(id: string, ms: number | null | undefined) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return
  const samples = replies.get(id) || []
  samples.push(ms)
  if (samples.length > 20) samples.shift()
  replies.set(id, samples)
}
export function pingStats(id: string) {
  const values = replies.get(id)
  if (!values?.length) return null
  return {
    low: Math.min(...values), high: Math.max(...values), count: values.length,
    mean: Math.round(values.reduce((a, b) => a + b, 0) / values.length),
  }
}
export function pingSummary(id: string) {
  const s = pingStats(id)
  return s ? 'ICMP · мин. ' + s.low + ' · сред. ' + s.mean + ' · макс. ' + s.high + ' мс · замеров ' + s.count
    : 'Нет ответов ICMP'
}

// Average each local calendar day first so partial days do not bias busier weekdays.
export function weekdays(points: readonly Sample[], capacity: number) {
  const days = new Map<number, { sum: number; count: number }>()
  for (const p of points) {
    if (!Number.isFinite(p?.time) || !Number.isSafeInteger(p.players) || p.players < 0) continue
    const key = new Date(p.time).setHours(0, 0, 0, 0)
    if (!Number.isFinite(key)) continue
    const day = days.get(key) || { sum: 0, count: 0 }
    day.sum += p.players
    day.count++
    days.set(key, day)
  }
  const groups = Array.from({ length: 7 }, (): number[] => [])
  for (const [key, day] of days)
    groups[(new Date(key).getDay() + 6) % 7]?.push(day.sum / day.count)
  return groups.map(samples => {
    if (!samples.length || !(capacity > 0)) return null
    return Math.round(100 * samples.reduce((a, b) => a + b, 0) / samples.length / capacity)
  })
}

export function reached(item: Pick<Server, 'online' | 'players' | 'max'>, target?: number) {
  return target !== undefined && !!item.online && Number.isSafeInteger(item.players) && item.players >= 0 &&
    Number.isSafeInteger(item.max) && Number.isSafeInteger(target) && target > 0 &&
    item.max - item.players >= target
}
