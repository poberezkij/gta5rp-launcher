import { byFavorite, free, occupancy, recentChange } from '../../../ui/domain/population.js'
import { num } from '../../../ui/core/format.js'

export interface Server {
  id: string
  name: string
  icon?: string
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
  offline: boolean
  history: { time: number; counts: Record<string, number> }[]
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
  retry(): void
  back(): void
  sort(key: Sort): void
  filter(query: string, slots: boolean, favorites: boolean): void
}

export const sortOptions = [
  { id: 'favorites', label: 'По умолчанию' },
  { id: 'online', label: 'По онлайну' },
  { id: 'ping', label: 'По пингу' },
]

export function rows(model: Model) {
  const now = Date.now()
  const list = model.servers.map(server => {
    const live = !model.offline && server.online
    const load = live ? occupancy(server) : null
    const delta = live ? recentChange(model.history, server.id, server.players, now) : null
    const favorite = model.favorites.has(server.id)
    return {
      server, favorite, live, load, delta,
      selected: server.id === model.selected,
      draggable: model.order === 'favorites' && favorite && model.favorites.size > 1,
      latency: model.ping ? model.latency(server) : undefined,
      threshold: model.threshold(server.id),
    }
  })
  if (model.order === 'online') return list.sort((a, b) => b.server.players - a.server.players)
  if (model.order === 'ping')
    return list.sort((a, b) => (a.latency?.value ?? Infinity) - (b.latency?.value ?? Infinity))
  const ranks = byFavorite(model.favorites)
  return list.sort((a, b) => ranks(a.server, b.server))
}
export type Row = ReturnType<typeof rows>[number]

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
