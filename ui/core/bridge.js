import { runtime, invoke } from './runtime.js'
import { temporaryStorage, flushSettings } from './storage.js'
import { migratedEntries } from '../domain/preferences.js'

export const loadPopulation = (server, range) => invoke('population', { server, range })
let receive
async function post(message) {
  if (message === 'close' || message === 'tray' || /^(install|installAfter|recover):/.test(message)) {
    const pending = flushSettings()
    if (pending) await pending
  }
  return invoke('dispatch', { message })
    .catch((error) => receive({ error: String(error), command: message }))
}
async function connect(handler) {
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
      e.button === 0 &&
      e.target.closest('header,aside') &&
      !e.target.closest('button,input,select,a,textarea')
    ) {
      post(e.detail === 2 ? 'max' : 'drag')
    }
  })
  return true
}

export { connect, post }
