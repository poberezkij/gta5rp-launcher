import { appStorage as localStorage } from '../core/storage.ts'
import { welcome } from '../features/legal/controller.ts'
import { bindSettingsShortcut } from '../features/settings/view.ts'
import { noticeCount } from '../features/notifications/controller.ts'
import { runtime } from '../core/runtime.ts'
import { connect, post, startupStep } from '../bridge/commands.ts'
import { $, brand, dialog, popup, toast, whenWindowReady } from '../core/dom.ts'
import { toggle } from '../core/navigation.ts'
import { connectSettings, onStorageFailure, prepareStorage, savePreference, storedArray } from '../core/storage.ts'
import { choose } from '../features/servers/controller.ts'
import { restoreFavorites } from '../features/servers/state.ts'
import { updates } from '../features/updates/state.ts'
import { windowState } from '../core/windowState.ts'
import { bindLaunch } from '../features/launch/controller.ts'
import { initDesktop } from './desktop.ts'
import { appearance } from '../features/settings/appearance.ts'
import { watchActivity } from './idle'
import { opening } from './intro'
import type { ShellActions } from './frame'
import { findPrevious } from '../features/diagnostics/maintenance.ts'
import { syncReleaseMonitor, updateBar } from '../features/updates/releases.ts'
import { navigate, render } from './layout'
import { bindPortalRecovery, receive } from './events.ts'

import { migrateServer, repairPreferences } from '../domain/preferences.ts'
import { initializeSlots } from '../features/servers/slotWatch.ts'
import { migrateTheme } from '../domain/themes.ts'
import { mount } from 'svelte'
import { showDialog } from '../features/settings/view.ts'

declare global {
  interface Window {
    orbitPreview?: boolean
    freshProfile?: boolean
    uiSmoke?: boolean
    startInTray?: boolean
    safeMode?: boolean
    isolatedMode?: boolean
  }
}

function recoveryNotice(repaired: string[]) {
  if (!window.safeMode && !repaired.length) return
  function notify(): void {
    if (!window.safeMode) return toast('Повреждённые настройки восстановлены · ' + repaired.length)
    if (!updates.version) return void setTimeout(() => whenWindowReady(notify), 500)
    popup('Безопасный запуск', [runtime.prompts.recovery({
      close: () => dialog.close(), restore: findPrevious,
    })])
  }
  setTimeout(() => whenWindowReady(notify), 500)
}
export async function start() {
  let shown!: () => void
  const visible = new Promise<void>(resolve => { shown = resolve })
  const importLegacy = await connect(event => {
    if (event.shellReady) shown()
    if (!window.isolatedMode || event.exitRequested || event.shellReady) receive(event)
  })
  if (!importLegacy) return
  const preview = window.orbitPreview ? await import('../../ui/preview.js') : null
  await welcome(preview)
  if (window.isolatedMode) {
    document.body.classList.add('isolated')
    appearance()
    $('intro').hidden = true
    const { default: Center } = await import('../features/diagnostics/Center.svelte')
    mount(Center, { target: document.body, props: { isolated: true } })
    await startupStep(runtime.ipc.invoke('dispatch', { message: 'ready' }))
    if (preview) await preview.checkIsolation()
    return
  }
  // Read before touching the compatibility cache. Damaged profiles stay temporary.
  const snapshot = await startupStep(runtime.ipc.read()).catch(() => undefined)
  if (snapshot === undefined || snapshot?.recovered) prepareStorage({})
  else importLegacy()
  if (!window.safeMode) migrateTheme(localStorage,matchMedia('(prefers-color-scheme:light)').matches)
  if (localStorage.launchMode === 'official') localStorage.removeItem('directNoticeV1')
  localStorage.removeItem('launchMode')
  localStorage.removeItem('reportOfferV3')
  if (snapshot !== undefined && !snapshot?.recovered) onStorageFailure(message => queueMicrotask(() => toast(message)))
  const repaired = repairPreferences(localStorage, savePreference)
  migrateServer(localStorage, savePreference)
  const recovered = snapshot === undefined || await startupStep(connectSettings(message => toast(message), {
    ipc: { read: async () => snapshot, save: runtime.ipc.save }, openSettings: runtime.openSettings,
  }))
  await startupStep(initializeSlots())
  restoreFavorites(storedArray('favorites'))
  runtime.bindShell({
    post: command => post(command === 'close' && localStorage.onClose === 'tray' ? 'tray' : command),
    navigate: id => { if (windowState.page !== id) navigate(id) },
    chooseServer: id => choose({ id }),
    select: () => toggle(windowState.page !== 'servers'),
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
  if (recovered) whenWindowReady(() => showDialog('Центр диагностики', { kind: 'diagnostic', temporary: true }))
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
