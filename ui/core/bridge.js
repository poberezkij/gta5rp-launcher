const tauri = window.__TAURI__
export const rosterPage = (server, section, offset) =>
  tauri.core.invoke('roster_page', { server, section, offset })
export const loadPopulation = (server, range) => tauri.core.invoke('population', { server, range })
let receive
function post(message) {
  return tauri.core
    .invoke('dispatch', { message })
    .catch((error) => receive({ error: String(error), command: message }))
}
async function connect(handler) {
  receive = handler

  if (location.hash.startsWith('#settings=')) {
    try {
      const values = JSON.parse(decodeURIComponent(location.hash.slice(10)))
      for (const [key, value] of Object.entries(values)) {
        if (key !== 'directNoticeV1' && key !== 'reportOfferV3' &&
            typeof value === 'string' && localStorage.getItem(key) === null)
          localStorage.setItem(key, value)
      }
      localStorage.setItem('orbitImported', '1')
    } catch {}
    history.replaceState(null, '', location.pathname)
  } else if (!localStorage.orbitImported && !location.hash) {
    if (await tauri.core.invoke('legacy').catch(() => false)) return
  }
  await tauri.event.listen('orbit', (event) => receive(event.payload))
  document.addEventListener('mousedown', (e) => {
    if (
      e.button === 0 &&
      e.target.closest('header,aside') &&
      !e.target.closest('button,input,select,a')
    ) {
      post(e.detail === 2 ? 'max' : 'drag')
    }
  })
  return true
}

export { connect, post }
