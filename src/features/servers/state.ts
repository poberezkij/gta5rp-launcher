import type { OrbitEvent } from '../../bridge/ipc.ts'
import { savePreference } from '../../core/storage.ts'
import { serverStatus, type ServerFeed } from '../../domain/portalStatus.ts'
import { moveFavorite, reorder } from '../../domain/population.ts'

interface ServerState extends ServerFeed {
  serverFilter: string
  favoritesOnly: boolean
  slotsOnly: boolean
  favorites: ReadonlySet<string>
  timings: Record<string, number | null>
  measuredAt: Record<string, number>
}

const data: ServerState = {
  servers: [], offline: false, serverIssue: '', lastRefresh: 0, savedAt: 0,
  serverFilter: '', favoritesOnly: false, slotsOnly: false,
  favorites: new Set(), timings: {}, measuredAt: {},
}
export const serverState: Readonly<ServerState> = data

export function setFilters(query = '', slots = false, favorites = false) {
  data.serverFilter = query
  data.slotsOnly = slots
  data.favoritesOnly = favorites
}

export function restoreFavorites(ids: Iterable<string>) {
  data.favorites = new Set(ids)
}

function saveFavorites(next: ReadonlySet<string>) {
  data.favorites = next
  savePreference('favorites', JSON.stringify([...next]))
}

export function toggleFavorite(id: string) {
  const next = new Set(data.favorites)
  if (!next.delete(id)) next.add(id)
  saveFavorites(next)
}

export function moveInList(id: string, target: string) {
  const next = reorder(data.favorites, id, target)
  if (next === data.favorites) return false
  saveFavorites(next)
  return true
}

export function swapFavorites(id: string, adjacent: string) {
  const next = moveFavorite(data.favorites, id, adjacent)
  if (next !== data.favorites) saveFavorites(next)
}

export function setLatency(id: string, ms: number | null) {
  data.measuredAt[id] = Date.now()
  data.timings[id] = ms
}

export function applyServers(event: OrbitEvent) {
  if (serverStatus(data, event)) return true
  data.timings = {}
  data.measuredAt = {}
  return false
}
