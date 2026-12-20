import { byFavorite, free, occupancy, recentChange, type PopulationRecord } from '../../../ui/domain/population.ts'
import { num } from '../../../ui/core/format.ts'
import { serverCount } from '../../../ui/domain/serverFreshness.ts'

export interface Server {
  id: string
  name: string
  icon?: string | null
  players: number
  max: number
  online: boolean
}

export interface Latency { value: number | null; summary: string }
export interface Filters { query: string; slotsOnly: boolean; favoritesOnly: boolean }
export type Sort = 'online' | 'ping' | 'favorites'
export interface Model extends Filters {
  servers: Server[]
  selected?: string
  favorites: Set<string>
  order: Sort
  ping: boolean
  checked: string
  previous: boolean
  snapshot: boolean
  loading?: boolean
  issue?: string
  history: PopulationRecord[]
  latency(item: Server): Latency
  threshold(id: string): number | undefined
}
export interface Actions {
  choose(item: Server): void
  favorite(id: string): void
  move(id: string, target: string): void
  showHistory(item: Server): void
  configureSlots(item: Server, remaining?: number): void
  refresh(): void
  retry(): Promise<void>
  back(): void
  sort(key: Sort): void
  filter(query: string, slots: boolean, favorites: boolean): void
}

export const sortOptions = [
  { id: 'favorites', label: 'По умолчанию' },
  { id: 'online', label: 'По онлайну' },
  { id: 'ping', label: 'По пингу' },
]

function byPing(a: { latency?: Latency }, b: { latency?: Latency }) {
  const left = a.latency?.value ?? Infinity
  const right = b.latency?.value ?? Infinity
  return left === right ? 0 : left - right
}

export function rows(model: Model) {
  const now = Date.now()
  const list = model.servers.map(server => {
    const live = !model.previous && server.online
    const load = live ? occupancy(server) : null
    const delta = live ? recentChange(model.history, server.id, server.players, now) : null
    const favorite = model.favorites.has(server.id)
    return {
      server, favorite, live, load, delta,
      previous: model.previous ? serverCount(server, model.snapshot) : undefined,
      selected: server.id === model.selected,
      draggable: model.order === 'favorites' && favorite && model.favorites.size > 1,
      latency: model.ping ? live ? model.latency(server) : { value: null, summary: '' } : undefined,
      threshold: model.threshold(server.id),
    }
  })
  if (model.order === 'online') return list.sort((a, b) =>
    Number(b.live) - Number(a.live) || b.server.players - a.server.players)
  if (model.order === 'ping') return list.sort(byPing)
  const ranks = byFavorite(model.favorites)
  return list.sort((a, b) => ranks(a.server, b.server))
}
export type Row = ReturnType<typeof rows>[number]

// The selected server can be probed independently of the full batch.
export function updateLatency(list: Row[], id: string, next: Latency, order: Sort) {
  const row = list.find(item => item.server.id === id)
  if (!row?.live || !row.latency) return
  const changed = row.latency.value !== next.value
  if (!changed && row.latency.summary === next.summary) return
  row.latency = next
  if (changed && order === 'ping') list.sort(byPing)
}

export function filterRows(list: Row[], filters: Filters) {
  const query = filters.query.trim().toLowerCase()
  if (!query && !filters.slotsOnly && !filters.favoritesOnly) return list
  return list.filter(({ live, server, favorite }) =>
    (!filters.slotsOnly || (live && free(server))) &&
    (!filters.favoritesOnly || favorite) && (!query || server.name.toLowerCase().includes(query)))
}

export function trend(delta: number | null) {
  if (delta == null) return '—'
  if (delta === 0) return 'Без изменений'
  return (delta > 0 ? '+' : '−') + num(Math.abs(delta))
}

export function emptyMessage(model: Model, filters: Filters) {
  if (!model.servers.length) {
    if (model.loading) return 'Получаем список серверов…'
    return model.issue || 'Список серверов недоступен'
  }
  if (model.previous && filters.slotsOnly) return 'Без свежих данных нельзя определить свободные места'
  if (filters.query.trim()) return 'Серверы по этому запросу не найдены'
  if (filters.favoritesOnly && !model.servers.some(s => model.favorites.has(s.id)))
    return 'Добавьте сервер в избранное с помощью звезды'
  if (filters.slotsOnly) return filters.favoritesOnly
    ? 'В избранном нет серверов со свободными местами' : 'Сейчас нет серверов со свободными местами'
  return 'Нет подходящих серверов'
}
