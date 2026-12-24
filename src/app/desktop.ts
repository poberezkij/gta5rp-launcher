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
import { serverRefresh } from './manualRefresh.ts'

export function initDesktop() {
  const stopObserving = observeDelays(window.PerformanceObserver, () => ({
    visible: !document.hidden && !windowState.inTray && (!launch.runningEdition || document.hasFocus()),
    page: windowState.page,
  }), journal)
  function focusState() {
    document.body.classList.toggle('backgrounded', document.hidden)
    document.body.classList.toggle('unfocused', !window.orbitPreview && !document.hasFocus())
  }
  const listeners = new AbortController()
  const { signal } = listeners
  document.addEventListener('visibilitychange', focusState, { signal })
  window.addEventListener('blur', focusState, { signal })
  window.addEventListener('focus', focusState, { signal })
  focusState()
  let lastPoll = Date.now()
  const polling = setInterval(() => {
    const now = Date.now()
    const refreshVisible = canRefresh() && (!launch.runningEdition || windowState.page === 'servers')
    if (now - lastPoll >= 119000 && now - serverState.lastRefresh >= 110000 &&
        (refreshVisible || storedArray('watchSlots').length)) {
      lastPoll = now
      serverRefresh.background()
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
  }, { signal })
  window.addEventListener('pagehide', () => {
    clearInterval(polling)
    listeners.abort()
    stopObserving?.()
  }, { once: true })
}
