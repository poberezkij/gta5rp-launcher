import { receiveUpdate } from './events/updates.js'
import { receiveGame } from './events/game.js'
import { receiveNews } from './events/news.js'
import { portalMessage, portalRetries, serverStatus } from './domain/portalStatus.js'
import { pathResults } from './screens/maintenance.js'
import { recordPing } from './domain/serverInsights.js'
import { refreshHistory } from './screens/serverHistory.js'
import { collect, displayLatency } from './screens/servers.js'
import { state } from './core/state.js'
import { resumeBanner, stopPlayback } from './screens/news.js'
import { render } from './core/navigation.js'
import { $, toast } from './core/dom.js'
import { post } from './core/bridge.js'
import { startupProgress } from './shell/intro.js'
import { journal, observeService, rememberVersion } from './screens/diagnostics.js'
import { launchStatus, refreshPing } from './shell/launch.js'
import { failure } from './shell/notifications.js'
import { checkUpdates, whatsNew } from './screens/releases.js'

const retryPortal = portalRetries(post, () => state.inTray || document.hidden || window.navigator?.onLine === false)
export function bindPortalRecovery() {
  window.addEventListener('online', retryPortal.resume)
  document.addEventListener('visibilitychange', retryPortal.resume)
}

function receive(d) {
  observeService(d)
  if (receiveUpdate(d)) return
  if (d.alreadyRunning) {
    toast('Лаунчер уже запущен')
    state.duplicate = document.querySelector('output').textContent.includes('Лаунчер уже запущен')
    return
  }
  if ('reporting' in d) {
    state.reporting = d.reporting
    if (!d.version) {
      if (!state.version) return
      if (state.page === 'settings') render()
      toast(d.reporting ? 'Диагностика Sentry включена' : 'Отправка отключена. Очередь очищена.')
      return
    }
  }
  if (d.command === 'reportsOn' || d.command === 'reportsOff') {
    if (state.page === 'settings') render()
  }
  if ('inTray' in d) {
    state.inTray = d.inTray
    if (d.inTray) stopPlayback()
    else {
      retryPortal.resume()
      if (window.startInTray) {
        window.startInTray = false
        post('projects')
        post('devRefresh')
        if (localStorage.check !== 'false') checkUpdates()
      }
      resumeBanner()
      if (state.page === 'home') render(true)
      refreshPing()
    }
    document.body.classList.toggle('asleep', state.inTray)
    if (!state.inTray && Date.now() - state.lastRefresh > 110000) {
      state.offline = true
      render()
      $('status').textContent = 'Обновляем…'
      if (!retryPortal.waitingForServers()) post('refresh')
    }
    return
  }
  startupProgress(d)
  if (!window.orbitPreview) retryPortal(d)
  if (receiveNews(d)) return
  if (d.desktop) {
    state.desktop = d.desktop
    if (state.page === 'settings') render()
    if (state.version) post('rendered')
    return
  }
  if (d.ping) {
    state.measuredAt[d.ping] = Date.now()
    state.timings[d.ping] = d.ms
    recordPing(d.ping, d.ms)
    refreshHistory(d.ping)
    if (state.page === 'servers') displayLatency(d.ping)
    if (!state.pendingServer && !state.runningEdition) launchStatus()
    return
  }
  if ('rage' in d) {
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
  if ('games' in d) {
    state.games = d.games
    state.scanned = true
    state.hardware.games = state.games
    if (d.checkedPaths) pathResults(null, d.stores)
    if (state.page === 'settings' || state.page === 'profile') render()
    else launchStatus()
    return
  }
  if ('cacheBytes' in d || 'cacheSize' in d) {
    const cleared = 'cacheBytes' in d
    state.cacheBytes = cleared ? d.cacheBytes : d.cacheSize
    if (cleared) toast('Кэш очищен')
    if (state.page === 'settings' && $('launcherData')) render()
    return
  }
  if ('system' in d) {
    state.hardware = d.system
    state.games = state.hardware.games
    state.rage = !!state.hardware.ragePath
    state.rageRepair = !!state.hardware.rageRepair
    if (state.page === 'settings') render()
    return
  }
  if (d.diagnosticSaved) return toast('Сводка сохранена')
  if (receiveGame(d)) return
  if (d.error) {
    if (d.command === 'checkPaths') return pathResults(d.error)
    if (d.command === 'focusRage' || d.command?.startsWith('revealLaunch:')) return toast(d.error)
    if (d.command?.startsWith('server')) {
      state.launchChecking = false
      state.rageSetupStage = ''
      state.launchProgress = null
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
      d.eventId,
    )
  }
  if (d.started) return toast(d.started)
  if (d.list || d.offline) {
    if (!serverStatus(state, d)) {
      $('refresh').title = 'Повторить запрос списка серверов'
      state.timings = {}
      state.measuredAt = {}
      journal('Серверы', portalMessage(state.serverIssue))
    } else {
      $('refresh').title =
        'Обновить серверы · данные на ' + new Date(state.lastRefresh).toLocaleTimeString('ru')
      collect(d.list)
      refreshPing()
    }
    refreshHistory()
  }
  render(!!(d.list || d.offline) && ['settings', 'updates'].includes(state.page))
}

export { receive }
