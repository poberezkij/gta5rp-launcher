import type { OrbitEvent } from '../../src/bridge/ipc.ts'
import { runtime, invoke } from './runtime.ts'
import { appStorage as localStorage, temporaryStorage, flushSettings } from './storage.ts'
import { migratedEntries } from '../domain/preferences.ts'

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

async function post(message: string) {
  try {
    if (['close', 'tray', 'repair'].includes(message) || /^(install|installAfter|recover):/.test(message)) {
      const pending = flushSettings()
      if (pending) await pending
    }
    await invoke('dispatch', { message })
  } catch (error) {
    receive?.({ error: String(error), command: message })
  }
}
async function connect(handler: Receiver) {
  receive = handler

  if (location.hash.startsWith('#settings=')) {
    try {
      const values = JSON.parse(decodeURIComponent(location.hash.slice(10)))
      for (const [key, value] of migratedEntries(values)) {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
      }
      localStorage.setItem('orbitImported', '1')
    } catch {}
    history.replaceState(null, '', location.pathname)
  } else if (!temporaryStorage() && !localStorage.orbitImported && !location.hash) {
    if (await invoke('legacy').catch(() => false)) return
  }
  await runtime.ipc.listen(receive)
  document.addEventListener('mousedown', (e) => {
    if (
      e.button === 0 && e.target instanceof Element &&
      e.target.closest('header,aside') &&
      !e.target.closest('button,input,select,a,textarea')
    ) {
      post(e.detail === 2 ? 'max' : 'drag')
    }
  })
  return true
}

export { connect, post }
