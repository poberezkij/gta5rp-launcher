import type { Server } from '../../src/features/servers/model.ts'
import { readPopulation, type PopulationRecord } from '../domain/population.ts'
import { portalMessage } from '../domain/portalStatus.ts'
import { dialog, popup } from '../core/dom.ts'
import { loadPopulation } from '../core/bridge.ts'
import { runtime } from '../core/runtime.ts'
import { state } from '../core/state.ts'
import { preference } from '../core/storage.ts'

// A day can contain 750 samples. Share one parsed snapshot between the list
// and the chart, keyed by the actual setting so profile resets are immediate.
let snapshot: string | null | undefined
let samples: PopulationRecord[] = []
export function localPopulation() {
  const value = preference('population')
  if (snapshot !== value) {
    snapshot = value
    samples = readPopulation(value)
  }
  return samples
}

export function lastSuccess() {
  const time = state.lastRefresh || state.savedAt || localPopulation().at(-1)?.time
  if (time == null || !Number.isFinite(time)) return state.offline ? portalMessage(state.serverIssue) : 'Обновляем…'
  const stamp = new Date(time).toLocaleTimeString('ru')
  const date = time < new Date().setHours(0, 0, 0, 0) ? new Date(time).toLocaleDateString('ru') + ' ' : ''
  return (state.offline ? 'Сохранено · ' : 'Обновлено в ') + date + stamp
}

export function refreshHistory(pingId?: string) {
  if (dialog.open) runtime?.serversUi?.refreshHistory(pingId)
}

export function showHistory(item: Server) {
  const panel = runtime.serversUi.history({
    item,
    servers: state.servers,
    load: loadPopulation,
    current: () => state.servers.find(s => s.id === item.id),
    local: localPopulation,
    lastRefresh: () => state.offline ? 0 : state.lastRefresh,
    paused: () => (document.hidden || state.inTray) && !window.orbitPreview,
    lastSuccess,
  })
  popup(item.name + ' · Онлайн', [panel])
  refreshHistory()
}
