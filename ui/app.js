import { appStorage as localStorage } from './core/storage.js'
import { welcome } from './screens/legal.js'
import { bindSettingsShortcut } from './screens/settingsView.js'
import { readyIcons } from './shell/notifications.js'
import { connect, post } from './core/bridge.js'
import { $, brand, dialog, button, node, popup, toast } from './core/dom.js'
import { bindCommunity } from './shell/community.js'
import { bindNavigation, pages, toggle } from './core/navigation.js'
import { connectSettings, onStorageFailure, savePreference, storedArray } from './core/storage.js'
import { state } from './core/state.js'
import { bindLaunch } from './shell/launch.js'
import { initDesktop } from './shell/desktop.js'
import { appearance } from './screens/appearance.js'
import { opening } from './shell/intro.js'
import { findPrevious } from './screens/maintenance.js'
import { syncReleaseMonitor, updateBar } from './screens/releases.js'
import { navigate, render } from './shell/layout.js'
import { bindPortalRecovery, receive } from './events.js'

import { migrateServer, repairPreferences } from './domain/preferences.js'
import { initializeSlots } from './screens/slotWatch.js'
import { migrateTheme } from './domain/themes.js'

function recoveryNotice(repaired) {
  if (!window.safeMode && !repaired.length) return
  function notify() {
    if (!$('intro').hidden || dialog.open || state.inTray) return setTimeout(notify, 500)
    if (!window.safeMode) return toast('Повреждённые настройки восстановлены · ' + repaired.length)
    if (!state.version) return setTimeout(notify, 500)
    popup('Безопасный запуск', [
      node(
        'p',
        'Временно включена стандартная тема без анимаций. Настройки и избранное сохранены.',
      ),
      node('p', 'Если проблема повторяется, проверьте резервную копию. При её отсутствии поищем выпуск в сети.'),
      button('Продолжить', () => dialog.close(), 'installRelease'),
      button('Восстановить предыдущую версию', findPrevious),
    ])
  }
  setTimeout(notify, 500)
}
export async function start() {
  bindNavigation({ navigate, render })
  if (!(await connect(receive))) return
  const preview = window.orbitPreview ? await import('./preview.js') : null
  await welcome(preview)
  if (!window.safeMode) migrateTheme(localStorage,matchMedia('(prefers-color-scheme:light)').matches)
  if (localStorage.launchMode === 'official') localStorage.removeItem('directNoticeV1')
  localStorage.removeItem('launchMode')
  localStorage.removeItem('reportOfferV3')
  onStorageFailure(message => queueMicrotask(() => toast(message)))
  const repaired = repairPreferences(localStorage, savePreference)
  migrateServer(localStorage, savePreference)
  await connectSettings(message => toast(message))
  await initializeSlots()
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
  bindSettingsShortcut()
  bindLaunch()
  for (const id of pages) $(id).onclick = () => {
    if (state.page !== id) navigate(id)
  }
  $('select').onclick = () => toggle(!state.choosing)
  $('refresh').onclick = () => {
    post('refresh')
    $('status').textContent = 'Обновляем…'
  }
  document.onkeydown = (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) toggle(false)
  }
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key === 'F4' && localStorage.onClose === 'tray') {
      e.preventDefault()
      post('tray')
    }
  })
  initDesktop()
  if (!preview) bindPortalRecovery()
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => {
    if ((localStorage.motion ?? 'system') === 'system') appearance()
  })
  appearance()
  if (preview && window.uiSmoke) {
    $('intro').hidden = true
    return preview.smoke(receive)
  }
  opening()
  recoveryNotice(repaired)
  updateBar()
  render()
  post('ready')
  syncReleaseMonitor()

  brand
    .decode()
    .then(() => {
      brand.hidden = false
      $('fallback').hidden = true
    })
    .catch(() => {})

  if (preview) await preview.runPreview()
}
