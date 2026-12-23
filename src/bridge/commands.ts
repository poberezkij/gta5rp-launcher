import type { OrbitEvent } from './ipc.ts'
import { runtime, invoke } from '../core/runtime.ts'
import { appStorage as localStorage, temporaryStorage, flushSettings } from '../core/storage.ts'
import { migratedEntries } from '../domain/preferences.ts'

export async function postLaunch(request: import('./ipc.ts').LaunchRequest) {
  try {
    await invoke('launch_game', { request })
  } catch (error) {
    receive?.({ error: String(error), command: 'server' })
  }
}

function isServer(id: string): id is `server${number}` {
  return /^server\d+$/.test(id)
}

export async function loadPopulation(server: string, range: '24h' | '7d' | '30d') {
  if (!isServer(server)) throw new Error('Некорректный идентификатор сервера')
  return invoke('population', { server, range })
}
type Receiver = (event: OrbitEvent) => void
let receive: Receiver | undefined
let historyTimeout: ReturnType<typeof setTimeout> | undefined

export function finishHistoryRequest() {
  clearTimeout(historyTimeout)
  historyTimeout = undefined
}

// The dispatch promise only acknowledges the command. The catalog travels
// separately, so a lost event must not permanently disable a manual retry.
export function requestHistory(manual: boolean) {
  finishHistoryRequest()
  const command = manual ? 'manualHistory' : 'history'
  const timeout = receive ? setTimeout(() => {
    if (historyTimeout === timeout) receive?.({ releaseError: true })
  }, 45000) : undefined
  historyTimeout = timeout
  void invoke('dispatch', { message: command }).catch(() => {
    if (receive && historyTimeout === timeout) receive({ releaseError: true })
  })
}

// A human may read the terms for any duration. Only bound individual IPC operations.
export async function startupStep<T>(operation: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Error('Startup timeout')), 15_000)
  })
  try { return await Promise.race([operation, deadline]) }
  finally { clearTimeout(timer) }
}

let deciding = false
async function beforeLeaving(message: string, pending: ReturnType<typeof flushSettings>) {
  if (deciding) return false
  deciding = true
  try {
    while (pending && !await startupStep(pending).catch(() => false)) {
      const decision = await runtime.prompts.decide(message === 'close' ? 'close' : 'maintenance')
      if (decision !== 'retry') return decision === 'continue'
      pending = flushSettings()
    }
    return true
  } finally { deciding = false }
}

async function post(message: string) {
  try {
    if (message === 'tray') void flushSettings()
    else if (message === 'close' || message === 'repair' || /^(install|installAfter|recover):/.test(message)) {
      const pending = flushSettings()
      if (pending && !await beforeLeaving(message, pending)) {
        if (message !== 'close') receive?.({ downloadCancelled: true })
        return
      }
    }
    await invoke('dispatch', { message })
  } catch (error) {
    receive?.({ error: String(error), command: message })
  }
}
async function connect(handler: Receiver) {
  receive = handler

  // Clear the fragment promptly, but leave the compatibility profile untouched until settings_read succeeds.
  let pending: ReturnType<typeof migratedEntries> | undefined
  if (!window.isolatedMode && location.hash.startsWith('#settings=')) {
    try { pending = migratedEntries(JSON.parse(decodeURIComponent(location.hash.slice(10)))) }
    catch { /* Ignore malformed transfers. */ }
    history.replaceState(null, '', location.pathname)
  } else if (!temporaryStorage() && !localStorage.orbitImported && !location.hash) {
    // Nothing to transfer on a clean install. Commit the marker only after settings_read.
    if (window.freshProfile) pending = []
    else if (await startupStep(invoke('legacy').catch(() => false))) return
  }
  const unsubscribe = await startupStep(runtime.ipc.listen(receive))
  window.addEventListener('pagehide', unsubscribe, { once: true })
  document.addEventListener('mousedown', (e) => {
    if (
      e.button === 0 && e.target instanceof Element &&
      e.target.closest('header,aside') &&
      !e.target.closest('button,input,select,a,textarea')
    ) {
      post(e.detail === 2 ? 'max' : 'drag')
    }
  })
  return function importLegacy() {
    if (!pending) return
    try {
      for (const [key, value] of pending) {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
      }
      localStorage.setItem('orbitImported', '1')
    } catch { /* Storage may be full. Leave the marker unset so migration can retry. */ }
  }
}

export { connect, post }
