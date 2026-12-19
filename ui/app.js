import { appStorage as localStorage } from './core/storage.js'
import { welcome } from './screens/legal.js'
import { bindSettingsShortcut } from './screens/settingsView.js'
import { noticeCount } from './shell/notifications.js'
import { runtime } from './core/runtime.js'
import { connect, post } from './core/bridge.js'
import { $, brand, dialog, popup, toast } from './core/dom.js'
import { bindNavigation, toggle } from './core/navigation.js'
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
    popup('Безопасный запуск', [runtime.prompts.recovery({
      close: () => dialog.close(), restore: findPrevious,
    })])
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
  runtime.bindShell({
    post: command => post(command === 'close' && localStorage.onClose === 'tray' ? 'tray' : command),
    navigate: id => { if (state.page !== id) navigate(id) },
    select: () => toggle(!state.choosing),
    refresh: () => post('refresh'),
    noticeCount,
    escape: () => toggle(false),
    altF4: event => {
      if (localStorage.onClose === 'tray') {
        event.preventDefault()
        post('tray')
      }
    },
  })
  bindSettingsShortcut()
  bindLaunch()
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
