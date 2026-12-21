import type { Server } from '../features/servers/model.ts'

export interface PopulationRecord {
  time: number
  counts: Record<string, number>
}
type Capacity = Pick<Server, 'online' | 'players' | 'max'>
type Identity = Pick<Server, 'id'>

const hour = 3600000
const validCount = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
const capacityKnown = (item: Capacity) =>
  !!item.online && validCount(item.players) && Number.isSafeInteger(item.max) && item.max > 0
const midnight = (now: number) => new Date(now).setHours(0, 0, 0, 0)
const hourLabel = (index: number) => String(index % 24).padStart(2, '0') + ':00'
export const dayAxis = [0, 6, 12, 18, 24].map(hourLabel)

export function hourRange(index: number) {
  return hourLabel(index) + ' – ' + hourLabel(index + 1)
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Saved history can predate validation in the native settings store.
// Keep valid readings from a row even if a different server's value is corrupt.
export function readPopulation(value: string | null | undefined): PopulationRecord[] {
  if (!value) return []
  let rows: unknown
  try { rows = JSON.parse(value) } catch { return [] }
  if (!Array.isArray(rows)) return []
  const entries: unknown[] = rows.slice(-750)
  const result: PopulationRecord[] = []
  for (const row of entries) {
    if (!record(row) || !validCount(row.time) || !Number.isFinite(new Date(row.time).getTime()) ||
        !record(row.counts)) continue
    const counts = Object.entries(row.counts).filter((entry): entry is [string, number] => validCount(entry[1]))
    result.push({ time: row.time, counts: Object.fromEntries(counts) })
  }
  return result
}

export function sample(history: readonly PopulationRecord[], servers: readonly Server[], now: number): PopulationRecord[] {
  const bucket = Math.floor(now / 120000)
  // Keep the 15-minute comparison across midnight, and the full day when clocks go back.
  const oldest = Math.min(now - 24 * hour + 1, midnight(now))
  const previous = history.filter(
    (row) => Number.isFinite(row?.time) && row.time >= oldest && Math.floor(row.time / 120000) < bucket,
  )
  const counts = Object.fromEntries(servers
    .filter(s => s.online && validCount(s.players))
    .map(s => [s.id, s.players] as const))
  return [...previous, { time: now, counts }].slice(-750)
}

export function free(s: Capacity) {
  return capacityKnown(s) && s.players < s.max
}
export function byFavorite(ids: ReadonlySet<string>) {
  const ranks = new Map([...ids].map((id, i) => [id, i]))
  return (a: Identity, b: Identity) => (ranks.get(a.id) ?? ids.size) - (ranks.get(b.id) ?? ids.size)
}
export function moveFavorite(ids: ReadonlySet<string>, id: string, other: string) {
  const order = [...ids]
  const i = order.indexOf(id),
    j = order.indexOf(other)
  if (i < 0 || j < 0) return ids
  order[i] = other
  order[j] = id
  return new Set(order)
}
export function occupancy(item: Capacity) {
  if (!capacityKnown(item)) return null
  const ratio = item.players / item.max
  return {
    remaining: Math.max(0, item.max - item.players),
    percent: Math.min(item.players < item.max ? 99 : 100, Math.round(100 * ratio)),
    level: ratio >= .95 ? 'bad' : ratio >= .8 ? 'warn' : 'good',
  } as const
}

export function recentChange(samples: readonly PopulationRecord[], id: string, players: number, now: number) {
  if (!validCount(players)) return null
  const cutoff = now - 15 * 60000
  let nearest = Infinity
  let delta = null
  for (const row of samples) {
    if (!Number.isFinite(row?.time)) continue
    const distance = Math.abs(row.time - cutoff)
    if (distance > 120000 || distance >= nearest) continue
    const previous = row.counts?.[id]
    if (!validCount(previous)) continue
    nearest = distance
    delta = players - previous
  }
  return delta
}

export function reorder(ids: ReadonlySet<string>, id: string, target: string) {
  const items = [...ids]
  const at = items.indexOf(id)
  const index = items.indexOf(target)
  if (index === at || index < 0 || at < 0) return ids
  items.splice(at, 1)
  items.splice(index, 0, id)
  return new Set(items)
}
