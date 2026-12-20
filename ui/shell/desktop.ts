import { journal } from '../screens/diagnostics.ts'
import { observeDelays } from '../domain/responsiveness.ts'
import { storedArray } from '../core/storage.ts'
import { probe } from '../screens/servers.ts'
import { content } from '../core/dom.ts'
import { state } from '../core/state.ts'
import { refreshPing } from './launch.ts'
import { post } from '../core/bridge.ts'
import { canRefresh } from '../core/probes.ts'

function animatePage() {
  if (document.body.classList.contains('still') || state.inTray || document.hidden ||
      (state.runningEdition && !document.hasFocus())) return
  content.getAnimations().forEach((a) => a.cancel())
  content.animate(
    [
      { opacity: 0.45 },
      { opacity: 1 },
    ],
    { duration: 165, easing: 'cubic-bezier(.2,.8,.2,1)' },
  )
}
function initDesktop() {
  observeDelays(window.PerformanceObserver, () => ({
    visible: !document.hidden && !state.inTray && (!state.runningEdition || document.hasFocus()),
    page: state.page,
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
    const refreshVisible = canRefresh() && (!state.runningEdition || state.page === 'servers')
    if (now - lastPoll >= 119000 && now - state.lastRefresh >= 110000 &&
        (refreshVisible || storedArray('watchSlots').length)) {
      lastPoll = now
      void post('refresh')
    }
    if (!refreshVisible) return
    if (state.page === 'servers') probe()
    else refreshPing()
  }, 30000)
  let lastScan = Date.now()
  window.addEventListener('focus', () => {
    if (!canRefresh()) return
    if (state.page === 'servers') probe()
    if (!state.runningEdition && Date.now() - lastScan > 15000) {
      lastScan = Date.now()
      void post('scan')
    }
  })
}
export { animatePage, initDesktop }
