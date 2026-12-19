import { portalMessage } from '../domain/portalStatus.js'
import { dialog, popup } from '../core/dom.js'
import { loadPopulation } from '../core/bridge.js'
import { runtime } from '../core/runtime.js'
import { state } from '../core/state.js'
import { storedArray } from '../core/storage.js'

export function lastSuccess() {
  const time = state.lastRefresh || state.savedAt || storedArray('population').at(-1)?.time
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
    local: () => storedArray('population'),
    lastRefresh: () => state.offline ? 0 : state.lastRefresh,
    paused: () => (document.hidden || state.inTray) && !window.orbitPreview,
    lastSuccess,
  })
  popup(item.name + ' · Онлайн', [panel])
  refreshHistory()
}
