import { runtime } from '../core/runtime.js'
import { state } from '../core/state.js'
import { $, content } from '../core/dom.js'
import { navigate } from '../core/navigation.js'
import { report } from './common.js'

export async function soak(readyMs) {
  const start = performance.now(),
    samples = []
  window.addEventListener('unhandledrejection', e => report({ error: String(e.reason) }))
  window.addEventListener('error', e => report({ error: e.message || 'Unhandled error' }))
  const stop = await runtime.ipc.onPreviewTick(() => {
    const elapsed = Math.floor((performance.now() - start) / 1000)
    const page = ['home', 'profile', 'servers', 'updates'][samples.length % 4]
    navigate(page)
    const existing = content.firstElementChild
    $(page).click()
    if (state.page !== page || !existing || content.firstElementChild !== existing) {
      stop()
      return report({ error: 'Repeated navigation to ' + page, elapsed })
    }
    samples.push([elapsed, document.querySelectorAll('*').length, performance.memory?.usedJSHeapSize])
    if (elapsed >= (window.quickSoak ? 50 : window.shortSoak ? 300 : 3600)) {
      stop()
      report({ samples, version: state.version, readyMs })
    }
  })
}
