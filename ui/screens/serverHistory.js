import { portalMessage } from '../domain/portalStatus.js'
import { dialog, popup } from '../core/dom.js'
import { loadPopulation } from '../core/bridge.js'
import { runtime } from '../core/runtime.js'
import { state } from '../core/state.js'
import { preference } from '../core/storage.js'

// A day can contain 750 samples. Share one parsed snapshot between the list
// and the chart, keyed by the actual setting so profile resets are immediate.
let snapshot
let samples = []
export function localPopulation() {
  const value = preference('population')
  if (snapshot !== value) {
    snapshot = value
    try {
      const parsed = JSON.parse(value || '[]')
      samples = Array.isArray(parsed) ? parsed : []
    } catch { samples = [] }
  }
  return samples
}

export function lastSuccess() {
  const time = state.lastRefresh || state.savedAt || localPopulation().at(-1)?.time
  if (!Number.isFinite(time)) return state.offline ? portalMessage(state.serverIssue) : 'Обновляем…'
  const stamp = new Date(time).toLocaleTimeString('ru')
  const date = time < new Date().setHours(0, 0, 0, 0) ? new Date(time).toLocaleDateString('ru') + ' ' : ''
  return (state.offline ? 'Сохранено · ' : 'Обновлено в ') + date + stamp
}

export function refreshHistory(pingId) {
  if (dialog.open) runtime?.serversUi?.refreshHistory(pingId)
}

export function showHistory(item) {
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
