import { journal } from '../features/diagnostics/controller.ts'
import { observeDelays } from '../domain/responsiveness.ts'
import { storedArray } from '../core/storage.ts'
import { probe } from '../features/servers/controller.ts'
import { windowState } from '../core/windowState.ts'
import { launch } from '../features/launch/session.ts'
import { serverState } from '../features/servers/state.ts'
import { refreshPing } from '../features/launch/controller.ts'
import { post } from '../bridge/commands.ts'
import { refreshContent } from './contentRefresh.ts'
import { canRefresh } from '../features/servers/probes.ts'

export function initDesktop() {
  observeDelays(window.PerformanceObserver, () => ({
    visible: !document.hidden && !windowState.inTray && (!launch.runningEdition || document.hasFocus()),
    page: windowState.page,
  }), journal)
  function focusState() {
    document.body.classList.toggle('backgrounded', document.hidden)
    document.body.classList.toggle('unfocused', !window.orbitPreview && !document.hasFocus())
  }
  document.addEventListener('visibilitychange', focusState)
  window.addEventListener('blur', focusState)
  window.addEventListener('focus', focusState)
  focusState()
  let lastPoll = Date.now()
  setInterval(() => {
    const now = Date.now()
    const refreshVisible = canRefresh() && (!launch.runningEdition || windowState.page === 'servers')
    if (now - lastPoll >= 119000 && now - serverState.lastRefresh >= 110000 &&
        (refreshVisible || storedArray('watchSlots').length)) {
      lastPoll = now
      void post('refresh')
    }
    if (!refreshVisible) return
    refreshContent()
    if (windowState.page === 'servers') probe()
    else refreshPing()
  }, 30000)
  let lastScan = Date.now()
  window.addEventListener('focus', () => {
    if (!canRefresh()) return
    refreshContent()
    if (windowState.page === 'servers') probe()
    if (!launch.runningEdition && Date.now() - lastScan > 15000) {
      lastScan = Date.now()
      void post('scan')
    }
  })
}
