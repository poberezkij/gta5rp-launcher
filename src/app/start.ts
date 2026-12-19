import { appStorage as localStorage } from '../../ui/core/storage.js'
import { welcome } from '../../ui/screens/legal.js'
import { bindSettingsShortcut } from '../../ui/screens/settingsView.js'
import { noticeCount } from '../../ui/shell/notifications.js'
import { runtime } from '../../ui/core/runtime.js'
import { connect, post } from '../../ui/core/bridge.js'
import { $, brand, dialog, popup, toast } from '../../ui/core/dom.js'
import { toggle } from '../../ui/core/navigation.js'
import { connectSettings, onStorageFailure, savePreference, storedArray } from '../../ui/core/storage.js'
import { state } from '../../ui/core/state.js'
import { bindLaunch } from '../../ui/shell/launch.js'
import { initDesktop } from '../../ui/shell/desktop.js'
import { appearance } from '../../ui/screens/appearance.js'
import { opening } from './intro'
import type { ShellActions } from './frame'
import { findPrevious } from '../../ui/screens/maintenance.js'
import { syncReleaseMonitor, updateBar } from '../../ui/screens/releases.js'
import { navigate, render } from './layout'
import { bindPortalRecovery, receive } from '../../ui/events.js'

import { migrateServer, repairPreferences } from '../../ui/domain/preferences.js'
import { initializeSlots } from '../../ui/screens/slotWatch.js'
import { migrateTheme } from '../../ui/domain/themes.js'

declare global {
  interface Window {
    orbitPreview?: boolean
    uiSmoke?: boolean
    startInTray?: boolean
    safeMode?: boolean
  }
}

function recoveryNotice(repaired: string[]) {
  if (!window.safeMode && !repaired.length) return
  function notify(): void {
    if (!$('intro')!.hidden || dialog.open || state.inTray) return void setTimeout(notify, 500)
    if (!window.safeMode) return toast('Повреждённые настройки восстановлены · ' + repaired.length)
    if (!state.version) return void setTimeout(notify, 500)
    popup('Безопасный запуск', [runtime.prompts.recovery({
      close: () => dialog.close(), restore: findPrevious,
    })])
  }
  setTimeout(notify, 500)
}
export async function start() {
  if (!(await connect(receive))) return
  const preview = window.orbitPreview ? await import('../../ui/preview.js') : null
  await welcome(preview)
  if (!window.safeMode) migrateTheme(localStorage,matchMedia('(prefers-color-scheme:light)').matches)
  if (localStorage.launchMode === 'official') localStorage.removeItem('directNoticeV1')
  localStorage.removeItem('launchMode')
  localStorage.removeItem('reportOfferV3')
  onStorageFailure((message: string) => queueMicrotask(() => toast(message)))
  const repaired = repairPreferences(localStorage, savePreference)
  migrateServer(localStorage, savePreference)
  await connectSettings((message: string) => toast(message))
  await initializeSlots()
  state.favorites = new Set(storedArray('favorites'))
  runtime.bindShell({
    post: command => post(command === 'close' && localStorage.onClose === 'tray' ? 'tray' : command),
    navigate: id => { if (state.page !== id) navigate(id) },
    select: () => toggle(state.page !== 'servers'),
    refresh: () => post('refresh'),
    noticeCount,
    escape: () => toggle(false),
    altF4: event => {
      if (localStorage.onClose === 'tray') {
        event.preventDefault()
        post('tray')
      }
    },
  } satisfies ShellActions)
  bindSettingsShortcut()
  bindLaunch()
  initDesktop()
  if (!preview) bindPortalRecovery()
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => {
    if ((localStorage.motion ?? 'system') === 'system') appearance()
  })
  appearance()
  if (preview && window.uiSmoke) {
    $('intro')!.hidden = true
    return preview.smoke(receive)
  }
  void opening(localStorage.intro === 'false' || !!window.startInTray)
  recoveryNotice(repaired)
  updateBar()
  render()
  post('ready')
  syncReleaseMonitor()

  brand
    .decode()
    .then(() => {
      brand.hidden = false
      $('fallback')!.hidden = true
    })
    .catch(() => {})

  if (preview) await preview.runPreview()
}
