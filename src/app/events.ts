import type { OrbitEvent } from '../bridge/ipc.ts'
import { appStorage as localStorage } from '../core/storage.ts'
import { receiveUpdate } from '../features/updates/events.ts'
import { receiveGame } from '../features/launch/events.ts'
import { receiveNews } from '../features/news/events.ts'
import { observeContent, refreshContent } from './contentRefresh.ts'
import { hasFreshServers, SERVER_FRESH_MS } from '../domain/serverFreshness.ts'
import { portalMessage, portalRetries, serverStatus } from '../domain/portalStatus.ts'
import { pathResults, skipPathResult } from '../features/diagnostics/maintenance.ts'
import { recordPing } from '../domain/serverInsights.ts'
import { refreshHistory } from '../features/servers/historyController.ts'
import { collect, displayLatency } from '../features/servers/controller.ts'
import { state } from '../core/state.ts'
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
  if (state.inTray || document.hidden || !state.servers.length || hasFreshServers(state)) return
  render(state.page !== 'servers' && state.page !== 'profile')
  refreshHistory()
}
const retryPortal = portalRetries(command => {
  if (command !== 'refresh') observeContent({ command })
  return post(command)
}, () => state.inTray || document.hidden || window.navigator?.onLine === false)
function resumeNetwork() {
  if (state.inTray || document.hidden || window.navigator?.onLine === false) return
  retryPortal.resume()
  refreshContent()
  resumeUpdates(state, localStorage.check !== 'false')
}
export function bindPortalRecovery() {
  if (recoveryBound) return
  recoveryBound = true
  window.addEventListener('online', resumeNetwork)
  document.addEventListener('visibilitychange', () => {
    // The article and cover deadline can both arrive during the short hide grace period.
    if (!document.hidden) {
      resumeBanner()
      redrawOldCounts()
    }
    resumeNetwork()
  })
}

function receive(d: OrbitEvent) {
  if (d.exitRequested) return post('close')
  if (skipPathResult(d)) return
  if (d.list || d.offline || (d.error && d.command === 'refresh')) runtime.finishRefresh?.()
  observeService(d)
  if (receiveUpdate(d)) return
  if (d.alreadyRunning) {
    toast('Лаунчер уже запущен')
    state.duplicate = !!document.querySelector('output')?.textContent?.includes('Лаунчер уже запущен')
    return
  }
  if (d.shellReady) return post('rendered')
  if (typeof d.inTray === 'boolean') {
    state.inTray = d.inTray
    if (d.inTray) stopPlayback()
    else {
      resumeNetwork()
      if (window.startInTray) {
        window.startInTray = false
        for (const command of ['projects', 'devRefresh']) {
          observeContent({ command })
          void post(command)
        }
        if (localStorage.check !== 'false') checkUpdates()
      }
      resumeBanner()
      if (state.page === 'home') render(true)
      refreshPing()
    }
    document.body.classList.toggle('asleep', state.inTray)
    if (!state.inTray && Date.now() - state.lastRefresh > 110000) {
      redrawOldCounts()
      if (!retryPortal.waitingForServers()) post('refresh')
    }
    return
  }
  runtime.startupProgress(d, state.offline)
  if (!window.orbitPreview) retryPortal(d)
  if (d.command === 'refresh' && d.error) d = { offline: true, portalIssue: 'request' }
  observeContent(d)
  if (receiveNews(d)) return
  if (d.desktop) {
    state.desktop = d.desktop
    if (state.page === 'settings') render()
    return
  }
  if (d.ping) {
    state.measuredAt[d.ping] = Date.now()
    state.timings[d.ping] = d.ms ?? null
    recordPing(d.ping, d.ms ?? null)
    refreshHistory(d.ping)
    if (state.page === 'servers') displayLatency(d.ping)
    if (!state.pendingServer && !state.runningEdition) launchStatus()
    return
  }
  if (typeof d.rage === 'boolean') {
    state.rage = d.rage
    state.rageRepair = !!d.rageRepair
  }
  if (d.paths) Object.assign(state.hardware, d.paths)
  if (d.version) {
    state.version = d.version
    rememberVersion(d.version)
  }
  if (d.uiStall) {
    const when = d.seconds ? 'Окно не отвечало не менее ' + d.seconds + ' с' : 'Предыдущий сеанс прерван после зависания окна'
    journal('Окно', when + '. Последняя операция — ' + d.uiStall)
  }
  if (d.releaseNotes) {
    if (window.orbitPreview) {
      delete localStorage.seenNotes
      state.previewUpdate = true
    }
    whatsNew(d.releaseNotes)
  }
  if (d.games) {
    state.games = d.games
    state.scanned = true
    state.hardware.games = state.games
    if (d.checkedPaths) pathResults(d)
    if (state.page === 'settings' || state.page === 'profile') render()
    else launchStatus()
    return
  }
  if ('cacheBytes' in d || 'cacheSize' in d) {
    const cleared = 'cacheBytes' in d
    state.cacheBytes = (cleared ? d.cacheBytes : d.cacheSize) ?? null
    if (cleared) {
      invalidateArticles()
      toast('Кэш очищен')
    }
    if (state.page === 'settings' && $('launcherData')) render()
    return
  }
  if ('system' in d) {
    state.hardware = { ...state.hardware, ...d.system, games: state.games, ragePath: state.hardware.ragePath }
    if (state.page === 'settings') render()
    return
  }
  if (d.diagnosticSaved) return toast('Сводка сохранена')
  if (receiveGame(d)) return
  if (d.error) {
    if (d.command?.startsWith('excerpt:')) {
      const [, articleId, articleRequest] = d.command.split(':')
      return receiveNews({ articleId, articleRequest, lines: [] })
    }
    if (d.command?.startsWith('server')) {
      state.launchChecking = false
      state.rageSetupStage = ''
      post('scan')
      state.pendingServer = ''
      state.retry = true
      if (d.error.includes('отменён в Windows')) {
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
    if (d.list && d.news && !state.projectNews?.length) invalidateArticles(d.news)
    clearTimeout(expires)
    if (!serverStatus(state, d)) {
      $('refresh').title = 'Повторить запрос списка серверов'
      state.timings = {}
      state.measuredAt = {}
      journal('Серверы', portalMessage(state.serverIssue))
    } else {
      if (recoveryBound) expires = setTimeout(redrawOldCounts, SERVER_FRESH_MS)
      $('refresh').title =
        'Обновить серверы · данные на ' + new Date(state.lastRefresh).toLocaleTimeString('ru')
      if (d.list) collect(d.list)
      refreshPing()
    }
    refreshHistory()
  }
  render(!!(d.list || d.offline) && ['settings', 'updates'].includes(state.page))
}

export { receive }
