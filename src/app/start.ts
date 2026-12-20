import { appStorage as localStorage } from '../../ui/core/storage.ts'
import { welcome } from '../../ui/screens/legal.ts'
import { bindSettingsShortcut } from '../../ui/screens/settingsView.ts'
import { noticeCount } from '../../ui/shell/notifications.ts'
import { runtime } from '../../ui/core/runtime.ts'
import { connect, post, startupStep } from '../../ui/core/bridge.ts'
import { $, brand, dialog, popup, toast, whenWindowReady } from '../../ui/core/dom.ts'
import { toggle } from '../../ui/core/navigation.ts'
import { connectSettings, onStorageFailure, savePreference, storedArray } from '../../ui/core/storage.ts'
import { state } from '../../ui/core/state.ts'
import { bindLaunch } from '../../ui/shell/launch.ts'
import { initDesktop } from '../../ui/shell/desktop.ts'
import { appearance } from '../../ui/screens/appearance.ts'
import { watchActivity } from './idle'
import { opening } from './intro'
import type { ShellActions } from './frame'
import { findPrevious } from '../../ui/screens/maintenance.ts'
import { syncReleaseMonitor, updateBar } from '../../ui/screens/releases.ts'
import { navigate, render } from './layout'
import { bindPortalRecovery, receive } from '../../ui/events.ts'

import { migrateServer, repairPreferences } from '../../ui/domain/preferences.ts'
import { initializeSlots } from '../../ui/screens/slotWatch.ts'
import { migrateTheme } from '../../ui/domain/themes.ts'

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
    if (!window.safeMode) return toast('Повреждённые настройки восстановлены · ' + repaired.length)
    if (!state.version) return void setTimeout(() => whenWindowReady(notify), 500)
    popup('Безопасный запуск', [runtime.prompts.recovery({
      close: () => dialog.close(), restore: findPrevious,
    })])
  }
  setTimeout(() => whenWindowReady(notify), 500)
}
export async function start() {
  let shown!: () => void
  const visible = new Promise<void>(resolve => { shown = resolve })
  if (!(await connect(event => {
    if (event.shellReady) shown()
    receive(event)
  }))) return
  const preview = window.orbitPreview ? await import('../../ui/preview.js') : null
  await welcome(preview)
  if (!window.safeMode) migrateTheme(localStorage,matchMedia('(prefers-color-scheme:light)').matches)
  if (localStorage.launchMode === 'official') localStorage.removeItem('directNoticeV1')
  localStorage.removeItem('launchMode')
  localStorage.removeItem('reportOfferV3')
  onStorageFailure((message: string) => queueMicrotask(() => toast(message)))
  const repaired = repairPreferences(localStorage, savePreference)
  migrateServer(localStorage, savePreference)
  await startupStep(connectSettings((message: string) => toast(message)))
  await startupStep(initializeSlots())
  state.favorites = new Set(storedArray('favorites'))
  runtime.bindShell({
    post: command => post(command === 'close' && localStorage.onClose === 'tray' ? 'tray' : command),
    navigate: id => { if (state.page !== id) navigate(id) },
    select: () => toggle(state.page !== 'servers'),
    refresh: () => post('refresh'),
    noticeCount,
    escape: () => toggle(false),
    altF4: event => {
      event.preventDefault()
      post(localStorage.onClose === 'tray' ? 'tray' : 'close')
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
  // The scan may continue after the shell has already appeared.
  await startupStep(Promise.race([visible, runtime.ipc.invoke('dispatch', { message: 'ready' })]))
  syncReleaseMonitor()
  const unwatch = watchActivity(window, idle => {
    // Older runtimes can retain their default memory policy.
    void runtime.ipc.invoke('idle_window', { idle }).catch(() => {})
  })
  window.addEventListener('pagehide', unwatch, { once: true })

  brand
    .decode()
    .then(() => {
      brand.hidden = false
      $('fallback')!.hidden = true
    })
    .catch(() => {})

  if (preview) await preview.runPreview()
}
