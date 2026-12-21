import { runtime } from '../../src/core/runtime.ts'
import { windowState } from '../../src/core/windowState.ts'
import { updates } from '../../src/features/updates/state.ts'
import { $, content } from '../../src/core/dom.ts'
import { report } from './common.js'

export async function soak(readyMs) {
  let wakeMs
  const start = performance.now(),
    samples = []
  window.addEventListener('unhandledrejection', e => report({ error: String(e.reason) }))
  window.addEventListener('error', e => report({ error: e.message || 'Unhandled error' }))
  const stop = await runtime.ipc.onPreviewTick(() => {
    const elapsed = Math.floor((performance.now() - start) / 1000)
    if (window.homeSoak) {
      if (wakeMs !== undefined) {
        stop()
        if (windowState.page !== 'servers' || !content.querySelector('.row')) return report({ error: 'Failed to open servers after idle' })
        return report({ samples, version: updates.version, readyMs, wakeMs })
      }
      // Leave the home page and autoplay alone. Verify that real artwork decoded.
      const hero = content.querySelector('.headline')
      const loaded = hero?.querySelectorAll('.bannerArt img.loaded:not([data-preview])').length ?? 0
      samples.push([elapsed, document.querySelectorAll('*').length, performance.memory?.usedJSHeapSize, loaded])
      if (elapsed >= 27) {
        if (windowState.page !== 'home' || !hero || !samples.some(row => row[3] > 0))
          return report({ error: 'Home benchmark requires a loaded banner' })
        const before = performance.now()
        $('servers').click()
        wakeMs = Math.round(performance.now() - before)
      }
      return
    }
    const page = ['home', 'profile', 'servers', 'updates'][samples.length % 4]
    const before = performance.now()
    $(page).click()
    const existing = content.firstElementChild
    $(page).click()
    if (windowState.page !== page || !existing || content.firstElementChild !== existing) {
      stop()
      return report({ error: 'Repeated navigation to ' + page, elapsed })
    }
    samples.push([elapsed, document.querySelectorAll('*').length, performance.memory?.usedJSHeapSize, Math.round(performance.now()-before)])
    if (elapsed >= (window.quickSoak ? 50 : window.shortSoak ? 300 : 3600)) {
      stop()
      report({ samples, version: updates.version, readyMs })
    }
  })
}
