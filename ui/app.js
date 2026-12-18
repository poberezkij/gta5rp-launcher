import { readyIcons } from './shell/notifications.js'
import { connect, post } from './core/bridge.js'
import { $, brand, dialog } from './core/dom.js'
import { bindCommunity } from './shell/community.js'
import { bindNavigation, pages, toggle } from './core/navigation.js'
import { storedArray } from './core/storage.js'
import { state } from './core/state.js'
import { bindLaunch } from './shell/launch.js'
import { initDesktop } from './shell/desktop.js'
import { appearance } from './screens/appearance.js'
import { opening } from './shell/intro.js'
import { syncReleaseMonitor, updateBar } from './screens/releases.js'
import { navigate, render } from './shell/layout.js'
import { receive } from './events.js'

export async function start() {
  bindNavigation({ navigate, render })
  if (!(await connect(receive))) return
  if (localStorage.lastServer) localStorage.server = localStorage.lastServer
  state.favorites = new Set(storedArray('favorites'))
  readyIcons()
  document
    .querySelectorAll('[data-go]')
    .forEach(
      (b) =>
        (b.onclick = () =>
          post(b.dataset.go === 'close' && localStorage.onClose === 'tray' ? 'tray' : b.dataset.go)),
    )
  $('dismiss').onclick = () => dialog.close()
  bindCommunity()
  bindLaunch()
  for (const id of pages) $(id).onclick = () => navigate(id)
  $('select').onclick = () => toggle(!state.choosing)
  $('refresh').onclick = () => {
    post('refresh')
    $('status').textContent = 'Обновляем…'
  }
  document.onkeydown = (e) => {
    if (e.key === 'Escape' && !dialog.open) toggle(false)
  }
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key === 'F4' && localStorage.onClose === 'tray') {
      e.preventDefault()
      post('tray')
    }
  })
  initDesktop()
  appearance()
  opening()
  updateBar()
  render()
  post('ready')
  syncReleaseMonitor()
  setInterval(() => {
    if (!state.inTray || storedArray('watchSlots').length) post('refresh')
  }, 120000)

  brand
    .decode()
    .then(() => {
      brand.hidden = false
      $('fallback').hidden = true
    })
    .catch(() => {})

  if (window.orbitPreview) (await import('./preview.js')).runPreview()
}
