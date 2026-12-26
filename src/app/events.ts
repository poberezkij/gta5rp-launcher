import type { OrbitEvent } from '../bridge/ipc.ts'
import { appStorage as localStorage } from '../core/storage.ts'
import { backgroundFeed, serverRefresh, projectRefresh, blogRefresh } from './manualRefresh.ts'
import { receiveUpdate } from '../features/updates/events.ts'
import { receiveGame } from '../features/launch/events.ts'
import { receiveNews } from '../features/news/events.ts'
import { observeContent, refreshContent } from './contentRefresh.ts'
import { hasFreshServers, SERVER_FRESH_MS } from '../domain/serverFreshness.ts'
import { portalMessage, portalRetries } from '../domain/portalStatus.ts'
import { pathResults, skipPathResult } from '../features/diagnostics/maintenance.ts'
import { recordPing } from '../domain/serverInsights.ts'
import { refreshHistory } from '../features/servers/historyController.ts'
import { collect, displayLatency } from '../features/servers/controller.ts'
import { updates, setVersion, markPreviewUpdate } from '../features/updates/state.ts'
import { windowState, setInTray, recordDuplicateNotice } from '../core/windowState.ts'
import { setDesktop, setPaths, setHardwareGames, setCacheBytes, setSystem } from '../features/settings/state.ts'
import { launch, setGames, setRageStatus, failLaunch } from '../features/launch/session.ts'
import { serverState, applyServers, setLatency } from '../features/servers/state.ts'
import { newsFeed, setNews } from '../features/news/state.ts'
import { resumeBanner, stopPlayback, invalidateArticles } from '../features/news/controller.ts'
import { render } from '../core/navigation.ts'
import { $, toast } from '../core/dom.ts'
import { post } from '../bridge/commands.ts'
import { runtime } from '../core/runtime.ts'
import { journal, observeService, rememberVersion } from '../features/diagnostics/controller.ts'
import { launchStatus, refreshPing } from '../features/launch/controller.ts'
import { failure } from '../features/notifications/controller.ts'
import { checkUpdates, whatsNew } from '../features/updates/releases.ts'

import { resumeChecks } from '../domain/updateHistory.ts'

const resumeUpdates = resumeChecks(() => checkUpdates())
let recoveryBound = false
let expires: ReturnType<typeof setTimeout> | undefined
function redrawOldCounts() {
  if (windowState.inTray || document.hidden || !serverState.servers.length || hasFreshServers(serverState)) return
  render(windowState.page !== 'servers' && windowState.page !== 'profile')
  refreshHistory()
}
const hidden = () => windowState.inTray || document.hidden
const recoveryPaused = () => hidden() || !!launch.runningEdition || window.navigator?.onLine === false
let catalogDue = false
const retryPortal = portalRetries(command => {
  if (command === 'refresh') return serverRefresh.background()
  observeContent({ command })
  backgroundFeed(command)
}, recoveryPaused)
function refreshStaleServers() {
  if (Date.now() - serverState.lastRefresh <= 110000) return
  if (!retryPortal.waitingForServers()) serverRefresh.background()
}
function resumeNetwork() {
  redrawOldCounts()
  if (recoveryPaused()) return
  retryPortal.resume()
  refreshStaleServers()
  if (window.startInTray) {
    window.startInTray = false
    for (const command of ['projects', 'devRefresh'] as const) {
      observeContent({ command })
      backgroundFeed(command)
    }
  } else refreshContent()
  // A check in flight already covers this tick. Preserve the reconnect
  // retry if its failure is delivered after the online event.
  const checkDue = catalogDue && !updates.checkingRelease
  catalogDue = false
  resumeUpdates(updates, localStorage.check !== 'false', checkDue ? 'periodic' : 'resume')
}
export function bindPortalRecovery() {
  if (recoveryBound) return
  recoveryBound = true
  window.addEventListener('online', resumeNetwork)
  document.addEventListener('visibilitychange', () => {
    // The article and cover deadline can both arrive during the short hide grace period.
    if (!document.hidden) resumeBanner()
    resumeNetwork()
  })
}

function receive(d: OrbitEvent) {
  if (d.exitRequested) return post('close')
  if (skipPathResult(d)) return
  if (d.releaseCheckDue) {
    if (recoveryPaused()) {
      catalogDue = localStorage.check !== 'false'
      return
    }
    resumeUpdates(updates, !hidden() && localStorage.check !== 'false', 'periodic')
    return
  }
  if (d.list || d.offline || (d.error && d.command === 'refresh')) serverRefresh.finish()
  if (d.project || (d.error && d.command === 'projects')) projectRefresh.finish()
  if (d.patches || (d.error && d.command === 'devRefresh')) blogRefresh.finish()
  observeService(d)
  const checking = updates.checkingRelease
  if (receiveUpdate(d)) {
    if (checking && !updates.checkingRelease) {
      if (!updates.releaseFailed) catalogDue = false
      resumeUpdates(updates, !recoveryPaused() && localStorage.check !== 'false', 'settled')
    }
    return
  }
  if (d.alreadyRunning) {
    toast('Лаунчер уже запущен')
    recordDuplicateNotice(!!document.querySelector('output')?.textContent?.includes('Лаунчер уже запущен'))
    return
  }
  if (d.shellReady) return post('rendered')
  if (typeof d.inTray === 'boolean') {
    setInTray(d.inTray)
    if (d.inTray) stopPlayback()
    else {
      if (window.startInTray) catalogDue = localStorage.check !== 'false'
      resumeNetwork()
      resumeBanner()
      if (windowState.page === 'home') render(true)
      refreshPing()
    }
    document.body.classList.toggle('asleep', windowState.inTray)
    return
  }
  runtime.startupProgress(d, serverState.offline)
  if (!window.orbitPreview) retryPortal(d)
  if (d.command === 'refresh' && d.error) d = { offline: true, portalIssue: 'request' }
  observeContent(d)
  if (receiveNews(d)) return
  if (d.desktop) {
    setDesktop(d.desktop)
    if (windowState.page === 'settings') render()
    return
  }
  if (d.ping) {
    setLatency(d.ping, d.ms ?? null)
    recordPing(d.ping, d.ms ?? null)
    refreshHistory(d.ping)
    if (windowState.page === 'servers') displayLatency(d.ping)
    if (!launch.pendingServer && !launch.runningEdition) launchStatus()
    return
  }
  if (typeof d.rage === 'boolean') setRageStatus(d.rage, d.rageRepair)
  if (d.paths) setPaths(d.paths)
  if (d.version) {
    setVersion(d.version)
    rememberVersion(d.version)
  }
  if (d.uiStall) {
    const when = d.seconds ? 'Окно не отвечало не менее ' + d.seconds + ' с' : 'Предыдущий сеанс прерван после зависания окна'
    journal('Окно', when + '. Последняя операция — ' + d.uiStall)
  }
  if (d.releaseNotes) {
    if (window.orbitPreview) {
      delete localStorage.seenNotes
      markPreviewUpdate()
    }
    whatsNew(d.releaseNotes)
  }
  if (d.games) {
    setGames(d.games)
    setHardwareGames(d.games)
    if (d.checkedPaths) pathResults(d)
    if (windowState.page === 'settings' || windowState.page === 'profile') render()
    else launchStatus()
    return
  }
  if ('cacheBytes' in d || 'cacheSize' in d) {
    const cleared = 'cacheBytes' in d
    setCacheBytes((cleared ? d.cacheBytes : d.cacheSize) ?? null)
    if (cleared) {
      invalidateArticles()
      toast('Кэш очищен')
    }
    if (windowState.page === 'settings' && $('launcherData')) render()
    return
  }
  if ('system' in d) {
    setSystem(d.system, launch.games)
    if (windowState.page === 'settings') render()
    return
  }
  if (d.diagnosticSaved) return toast('Сводка сохранена')
  const wasPlaying = !!launch.runningEdition
  if (receiveGame(d)) {
    if (wasPlaying && !launch.runningEdition && recoveryBound) resumeNetwork()
    return
  }
  if (d.error) {
    if (d.command?.startsWith('excerpt:')) {
      const [, articleId, articleRequest] = d.command.split(':')
      return receiveNews({ articleId, articleRequest, lines: [] })
    }
    if (d.command?.startsWith('server')) {
      const cancelled = d.error.includes('отменён в Windows')
      failLaunch(cancelled ? null : d.error)
      post('scan')
      if (cancelled) {
        launchStatus()
        return toast(d.error)
      }
    }
    launchStatus()
    return failure(
      d.error,
      d.command?.startsWith('server') ? 'launch' : '',
    )
  }
  if (d.started) return toast(d.started)
  if (d.list || d.offline) {
    if (d.list && d.news && !newsFeed.projectNews?.length) invalidateArticles(d.news)
    clearTimeout(expires)
    if (!applyServers(d)) {
      $('refresh').title = 'Повторить запрос списка серверов'
      journal('Серверы', portalMessage(serverState.serverIssue))
    } else {
      if (Array.isArray(d.news)) setNews(d.news)
      if (recoveryBound) expires = setTimeout(redrawOldCounts, SERVER_FRESH_MS)
      $('refresh').title =
        'Обновить серверы · данные на ' + new Date(serverState.lastRefresh).toLocaleTimeString('ru')
      if (d.list) collect(d.list)
      refreshPing()
    }
    refreshHistory()
  }
  render(!!(d.list || d.offline) && ['settings', 'updates'].includes(windowState.page))
}

export { receive }
