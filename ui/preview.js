import { appStorage as localStorage } from '../src/core/storage.ts'
// Loaded only in the isolated preview profile. Keep the full set of screen
// checks out of the smoke and soak paths.
import { launch } from '../src/features/launch/session.ts'
import { updates } from '../src/features/updates/state.ts'
import { $ } from '../src/core/dom.ts'
import { runtime } from '../src/core/runtime.ts'
import { checkUpdates } from '../src/features/updates/releases.ts'
import { report } from './preview/common.js'
export { checkWelcome } from './preview/welcome.js'

export async function smoke(receive) {
  const scenario = await import('./preview/smoke.js')
  return scenario.smoke(receive)
}

function ready() {
  return launch.scanned && runtime.startupSteps.size >= 4 && updates.releases && $('intro').hidden &&
    (!updates.previewUpdate || document.querySelector('dialog[open]'))
}

export async function runPreview() {
  const readyMs = Date.now() - Number(window.previewStarted)
  if (localStorage.check === 'false') checkUpdates()
  if (window.soak) {
    const { soak } = await import('./preview/soak.js')
    return soak(readyMs)
  }

  // The host may keep the window alive after receiving the result. Unregister
  // both timers and the rejection handler so a late timeout cannot overwrite it.
  let finished = false
  function finish(data) {
    if (finished) return
    finished = true
    clearTimeout(deadline)
    clearInterval(timer)
    window.removeEventListener('unhandledrejection', onRejection)
    return report(data)
  }
  const onRejection = e => finish({error: String(e.reason)})
  window.addEventListener('unhandledrejection', onRejection)
  const deadline = setTimeout(() => finish({
    error: 'preview timeout', steps: [...runtime.startupSteps],
  }), 75000)
  const timer = setInterval(async () => {
    try {
      if (window.restartSmoke) {
        if (updates.previewUpdate && $('title').textContent.includes(updates.version) &&
            document.querySelector('dialog[open] .releasePrompt li')) {
          return finish({ readyMs, updateNotes: true, version: updates.version })
        }
        return
      }
      if (!ready()) return
      clearInterval(timer)
      const { runSuite } = await import('./preview/suite.js')
      if (!finished) return finish(await runSuite(readyMs))
    } catch (error) {
      return finish({error: String(error)})
    }
  }, 400)
}
