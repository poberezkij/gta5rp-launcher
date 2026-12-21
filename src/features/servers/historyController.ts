import type { Server } from './model.ts'
import { readPopulation, type PopulationRecord } from '../../domain/population.ts'
import { serverReading } from '../../domain/serverFreshness.ts'
import { dialog, popup } from '../../core/dom.ts'
import { loadPopulation } from '../../bridge/commands.ts'
import { runtime } from '../../core/runtime.ts'
import { serverState } from './state.ts'
import { windowState } from '../../core/windowState.ts'
import { preference } from '../../core/storage.ts'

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

export function refreshHistory(pingId?: string) {
  if (dialog.open) runtime?.serversUi?.refreshHistory(pingId)
}

export function showHistory(item: Server) {
  const panel = runtime.serversUi.history({
    item,
    servers: serverState.servers,
    load: loadPopulation,
    current: () => serverState.servers.find(s => s.id === item.id),
    local: localPopulation,
    reading: now => serverReading(serverState, now),
    lastRefresh: () => serverState.lastRefresh,
    paused: () => (document.hidden || windowState.inTray) && !window.orbitPreview,
  })
  popup(item.name + ' · Онлайн', [panel])
  refreshHistory()
}
