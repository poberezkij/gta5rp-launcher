import { bindRuntime } from '../core/runtime.ts'
import { bindDom } from '../core/dom.ts'
import { prepareStorage } from '../core/storage.ts'
import { start } from './start'
import { navigate, render } from './layout'
import { startupTracker } from './startup'
import type { Page } from './frame'
import { desktop } from '../bridge/ipc'
import { LocalSettings } from '../features/settings/store'
import { renderProfile, destroyProfile } from '../features/profile/render'
import { mountDialog, prompts } from './dialog'
import { icon } from '../components/ui/glyph'
import { syncSnow } from './snow'
import { mountShell } from './controls'
import { homeUi } from '../features/home'
import { legalUi } from '../features/legal'
import { settingsUi } from '../features/settings'
import { newsUi } from '../features/news'
import { updatesUi } from '../features/updates'
import { serversUi } from '../features/servers'
import { launchUi } from '../features/launch'

const ipc = desktop(window.__TAURI__)
const shell = mountShell()
bindDom()
prepareStorage(window.isolatedMode ? {} : window)
const byPage = { home: homeUi, news: newsUi, servers: serversUi, settings: settingsUi, updates: updatesUi }
function clearPage(page: Exclude<Page, 'profile'>) {
  byPage[page].clear()
}
const services = { ipc, openSettings: LocalSettings.open, renderProfile, destroyProfile, ...shell,
  ...startupTracker(shell.bootProgress), mountDialog, prompts, icon, navigate, render,
  syncSnow, clearPage, homeUi, legalUi, settingsUi, newsUi, updatesUi, serversUi, launchUi }
export type Runtime = typeof services
bindRuntime(services)

if (window.orbitPreview) {
  const report = (error: unknown) => ipc.invoke('report', { data: { error: String(error) } })
  window.addEventListener('error', e => report(e.message))
  window.addEventListener('unhandledrejection', e => report(e.reason))
}
async function startupFailed(error: unknown) {
  if (window.orbitPreview) {
    await ipc.invoke('report', { data: { error: String(error) } }).catch(() => {})
    return
  }
  void ipc.invoke('agreement', { action: 'startupError' }).catch(() => {})
  const choice = await prompts.decide('startup')
  if (choice === 'continue') {
    await ipc.invoke('dispatch', { message: 'close' }).catch(() => location.reload())
  } else location.reload()
}

void start().catch(startupFailed)
