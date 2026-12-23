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

export async function checkIsolation() {
  for (let n = 0; n < 100 && !document.querySelector('.center textarea'); n++)
    await new Promise(resolve => setTimeout(resolve, 50))
  const snapshot = JSON.parse(document.querySelector('.center textarea')?.value || '{}')
  if (!snapshot.safeMode || snapshot.schema !== 1 || snapshot.network.portal !== null ||
      document.querySelector('#play')?.getClientRects().length) throw Error('Safe preview failed')
  for (const message of ['refresh', 'watchReleases', 'manualHistory']) {
    const blocked = await runtime.ipc.invoke('dispatch', { message }).then(() => false, () => true)
    if (!blocked) throw Error('Isolated IPC allowed ' + message)
  }
  const saveBlocked = await runtime.ipc.invoke('diagnostic_save', { id: 'preview' })
    .then(() => false, error => String(error) === 'Сохранение отключено в предпросмотре')
  if (!saveBlocked) throw Error('Unexpected save authorization in preview')
  const request = { serverId: 'server0', edition: 'Legacy', installIfMissing: false }
  const denied = await runtime.ipc.invoke('launch_game', { request })
    .then(() => false, error => String(error) === 'Действие недоступно в безопасном режиме')
  if (!denied) throw Error('Unexpected launch authorization in isolated preview')
  return report({ safeMode: true, previewVerified: true })
}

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
