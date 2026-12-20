import { flushSync } from 'svelte'
import { writable, type Readable } from 'svelte/store'
import { apiRange, chartSeries, periods } from '../../../ui/domain/populationChart.ts'
import { currentPlayers } from './chart'
import { SERVER_FRESH_MS, type serverReading } from '../../../ui/domain/serverFreshness.ts'
import { pingSummary, weekdays } from '../../../ui/domain/serverInsights.ts'
import type { Sample } from '../../bridge/ipc'
import type { Model, Server } from './model'

type Range = '24h' | '7d' | '30d'
type Period = keyof typeof periods
interface Feed {
  points: Sample[]
  pending?: boolean
  retryAt?: number
  stale?: boolean
}
interface Source {
  item: Server
  servers: Server[]
  load(id: string, range: Range): Promise<Sample[]>
  current(): Server | undefined
  local(): Model['history']
  lastRefresh(): number
  paused(): boolean
  reading(now: number): ReturnType<typeof serverReading>
}
export interface Line {
  id: string
  name: string
  color: string
  points: Sample[]
  ticks: { label: string; time: number }[]
  peak: number | null
  average: number | null
  interval: number
  period: Period
  start: number
  end: number
  now: number
  external: boolean
}
export interface Series extends Line { lines: Line[] }
export interface Chart {
  series: Series
  players: number | null
  previous: number | null
  updated: string
  ping: string
  days: (number | null)[]
  source: string
  loading: boolean
  failed: boolean
}

export const periodsList = Object.entries(periods).map(([id, label]) => ({ id, label }))
const cache = new Map<string, Feed>()
const ttl = 5 * 60_000
let active: ReturnType<typeof createHistory> | undefined

// "Today" and "24h" use one feed. Cache failures too, avoiding repeated requests while offline.
function lookup(source: Source, id: string, range: Range) {
  const key = id + ':' + range
  const cached = cache.get(key)
  if (source.paused()) return cached ?? { points: [] }
  if (cached?.pending || (cached?.retryAt && Date.now() < cached.retryAt)) return cached
  const entry: Feed = { points: cached?.points ?? [], pending: true }
  cache.set(key, entry)
  void source.load(id, range).then(data => {
    entry.points = Array.isArray(data) ? data : []
  }).catch(() => {
    entry.stale = true
  }).finally(() => {
    entry.retryAt = Date.now() + ttl
    entry.pending = false
    if (active?.includes(id, range)) active.refresh()
  })
  return entry
}

function createHistory(source: Source) {
  const { item } = source
  const servers = [item, ...source.servers.filter(s => s.id !== item.id)]
  const selected = new Map([[item.id, item]])
  const value = writable<Chart | undefined>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let period: Period = 'today'
  let host: HTMLElement | undefined

  function refresh(pingId?: string) {
    if (!host?.isConnected || !host.closest('dialog[open]')) return
    if (pingId) {
      if (item.id === pingId) value.update(chart => chart && { ...chart, ping: pingSummary(item.id) })
      return
    }
    clearTimeout(timer)
    const now = Date.now()
    const samples = source.local()
    const range: Range = apiRange(period)
    const style = getComputedStyle(host)
    const palette = ['accentText', 'compare-second', 'compare-third'].map(key =>
      style.getPropertyValue('--' + key).trim() || style.getPropertyValue('--accent').trim())
    const lines = [...selected.values()].map(({ id, name }, index) => {
      const feed: Feed = lookup(source, id, range)
      const row = chartSeries(period, now, feed.points, samples, id)
      return { ...row, name, id, color: palette[index]!, feed }
    })
    const data = lines[0]!
    const series: Series = { ...data, lines, points: lines.find(line => line.points.length)?.points ?? [] }
    const current = source.current()
    const reading = source.reading(now)
    const refreshed = reading.fresh ? source.lastRefresh() : 0
    const players = currentPlayers(current, refreshed, now)
    const previous = reading.previous && current && (current.online || reading.snapshot) ? current.players : null
    const summary = lines.map(line => line.external
      ? 'GTA Master List' + (line.feed.stale ? ' · сохранено' : '')
      : line.points.length ? 'Замеры на ПК' : line.feed.pending ? 'Загрузка…' : line.feed.stale ? 'Источник недоступен' : 'Нет данных')
    const caption = new Set(summary).size === 1 ? summary[0]!
      : summary.map((s, i) => lines[i]!.name + ' · ' + s).join('   /   ')
    const days = players != null && ['7d', '30d'].includes(period) && current?.max ? weekdays(data.points, current.max) : []
    flushSync(() => value.set({
      series, days, source: caption, players, previous,
      updated: reading.checked, ping: pingSummary(item.id),
      loading: lines.some(line => line.feed.pending),
      failed: lines.some(line => line.feed.stale),
    }))

    const next = new Date(now)
    next.setHours(next.getHours() + 1, 0, 0, 0)
    const retry = source.paused() ? ttl : Math.min(...lines.map(({ feed }) =>
      feed.pending || !feed.retryAt ? ttl : feed.retryAt - now))
    const expires = players == null ? Infinity : refreshed + SERVER_FRESH_MS - now
    timer = setTimeout(refresh, Math.max(1, Math.min(+next - now, retry, expires)))
  }

  return {
    item, servers, refresh, model: value as Readable<Chart | undefined>,
    includes: (id: string, range: Range) => selected.has(id) && apiRange(period) === range,
    retry() {
      const range = apiRange(period)
      for (const id of selected.keys()) {
        const feed = cache.get(id + ':' + range)
        if (feed?.stale && !feed.pending) feed.retryAt = 0
      }
      refresh()
    },
    setPeriod(key: string) {
      if (!Object.hasOwn(periods, key)) return
      period = key as Period
      refresh()
    },
    toggle(server: Server) {
      if (server.id === item.id) return
      if (selected.has(server.id)) selected.delete(server.id)
      else if (selected.size < 3) selected.set(server.id, server)
      refresh()
    },
    attach(element: HTMLElement) {
      host = element
      const update = () => refresh()
      document.addEventListener('visibilitychange', update)
      return () => {
        if (active?.refresh === refresh) active = undefined
        document.removeEventListener('visibilitychange', update)
        clearTimeout(timer)
        host = undefined
      }
    },
  }
}

export function openHistory(source: Source) {
  active = createHistory(source)
  return active
}
export function refreshHistory(id?: string) { active?.refresh(id) }
export type History = ReturnType<typeof createHistory>
