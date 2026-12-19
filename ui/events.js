import { portalMessage, serverStatus } from './domain/portalStatus.js'
import { pathResults, previousResult } from './screens/maintenance.js'
import { recordPing } from './domain/serverInsights.js'
import { afterLaunch } from './domain/preferences.js'
import { recordUpdate } from './domain/updateHistory.js'
import { refreshHistory } from './screens/serverHistory.js'
import { collect, displayLatency } from './screens/servers.js'
import { state } from './core/state.js'
import { receiveArticle, resumeBanner, stopPlayback } from './screens/news.js'
import { render } from './core/navigation.js'
import { $, toast } from './core/dom.js'
import { post } from './core/bridge.js'
import { startupProgress } from './shell/intro.js'
import { journal, observeService, rememberVersion } from './screens/diagnostics.js'
import { launchStatus, refreshPing } from './shell/launch.js'
import { failure, noticeCount } from './shell/notifications.js'
import { fillGame } from './screens/updates.js'
import { updateBar, updateNote, whatsNew, checkDeferred } from './screens/releases.js'
import { storedArray } from './core/storage.js'

function receive(d) {
  observeService(d)
  if (d.previousPatch || d.previousError) return previousResult(d.previousPatch, d.previousError, d.localBackup)
  if ('integrity' in d) {
    state.updateProgress = null
    updateBar()
    state.integrity = 'Файл проверен. Восстановление не требуется.'
    if (state.page === 'settings') render()
    return toast(state.integrity)
  }
  if (d.alreadyRunning) {
    toast('Лаунчер уже запущен')
    state.duplicate = document.querySelector('output').textContent.includes('Лаунчер уже запущен')
    return
  }
  if ('reporting' in d) {
    state.reporting = d.reporting
    if (!d.reporting) state.reportsPending = 0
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
      resumeBanner()
      if (state.page === 'home') render(true)
      refreshPing()
    }
    document.body.classList.toggle('asleep', state.inTray)
    if (!state.inTray && Date.now() - state.lastRefresh > 110000) {
      state.offline = true
      render()
      $('status').textContent = 'Обновляем…'
      post('refresh')
    }
    return
  }
  startupProgress(d)
  if (d.unavailable)
    journal(
      'Сеть',
      (d.unavailable === 'project' ? 'Новости · ' : 'Dev Blog · ') + portalMessage(d.portalIssue),
    )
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
  if ('patches' in d) {
    state.blogIssue = d.unavailable ? d.portalIssue : ''
    if (d.patches.length) state.cacheBlog = d.cached || ''
    if (d.patches.length || !state.patches?.length) state.patches = d.patches
    else toast('Не удалось обновить Dev Blog. Показаны предыдущие записи.')
    for (const item of state.patches) state.excerpts[item.id] = item.lines
    if (state.page === 'home' || state.page === 'updates') render()
    else if (state.page === 'servers') render()
    return
  }
  if ('rage' in d) {
    state.rage = d.rage
    state.rageRepair = !!d.rageRepair
  }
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
    state.hardware.games = state.games
    if (d.paths) Object.assign(state.hardware, d.paths)
    if (d.checkedPaths) pathResults()
    if (state.page === 'settings' || state.page === 'profile') render()
    else launchStatus()
    return
  }
  if ('cacheBytes' in d) {
    state.cacheBytes = d.cacheBytes
    if (!d.system) {
      toast('Кэш очищен')
      if (state.page === 'settings') render()
      return
    }
  }
  if ('system' in d) {
    state.reportsPending = d.reportsPending
    state.hardware = d.system
    state.games = state.hardware.games
    state.rage = !!state.hardware.ragePath
    state.rageRepair = !!state.hardware.rageRepair
    if (state.page === 'settings') render()
    return
  }
  if ('project' in d) {
    state.newsIssue = d.unavailable ? d.portalIssue : ''
    if (d.project.length) state.cacheNews = d.cached || ''
    if (d.project.length || !state.projectNews?.length) state.projectNews = d.project
    if (
      state.page === 'home' ||
      state.page === 'news' ||
      (state.page === 'updates' && state.updatesTab === 'game' && !state.patches?.length)
    )
      render()
    else noticeCount()
    return
  }
  if ('articleId' in d) {
    state.excerpts[d.articleId] = d.lines
    receiveArticle(d.articleId, d.video, d.savedStory)
    const p = $('excerpt' + d.articleId)
    if (p) fillGame(p, d.articleId)
    return
  }
  if (d.diagnosticSaved) return toast('Сводка сохранена')
  if ('progress' in d) {
    if (d.downloadId) state.downloadId = d.downloadId
    if (d.progress >= 100) {
      state.downloadId = ''
      state.cancelling = false
    }
    state.updatePhase = d.phase || 'download'
    if (d.total) state.downloadSize = d.total
    if ('bytes' in d) state.updateBytes = d.bytes
    state.downloadSource = d.source || ''
    state.updateSpeed = d.speed
    state.updateEta = d.eta
    state.updateProgress = d.progress
    if (d.phase === 'install' || d.phase === 'restart') launchStatus()
    updateBar()
    return
  }
  if (d.installDeferred) {
    state.updateProgress = null
    state.updatePhase = ''
    state.downloadId = ''
    state.cancelling = false
    state.heldVersion = state.afterGame = d.installDeferred
    updateBar()
    toast(d.packageReady ? 'Обновление скачано. Установим после выхода из игры.' : 'Обновление подождёт до выхода из игры.')
    // The game could have exited before the native event reached this window.
    setTimeout(checkDeferred, 3000)
    if (state.page === 'settings') render()
    return
  }
  if (d.installError || d.downloadCancelled) {
    state.downloadId = ''
    state.cancelling = false
    state.updateProgress = null
    if (!window.orbitPreview) recordUpdate(localStorage, '', d.downloadCancelled ? 'cancelled' : 'failed')
    launchStatus()
    updateBar()
    if (state.page === 'settings') render()
    if (d.downloadCancelled) return toast('Загрузка отменена')
    failure(d.installError, 'install', d.eventId)
    return
  }
  if (d.releaseError) {
    state.checkingRelease = false
    state.releaseFailed = true
    state.releaseRetryAt = Number(d.retryAt) * 1000 || 0
    state.releaseSource = ''
    journal('Обновления', updateNote())
    if (!state.releases)
      state.releases = storedArray('releaseCache').filter(
        (x) => typeof x?.tag === 'string' && typeof x.date === 'string' && typeof x.body === 'string',
      )
    if (state.manualUpdateCheck) toast(updateNote())
    state.manualUpdateCheck = false
    if (state.page === 'settings' || (state.page === 'updates' && state.updatesTab === 'launcher'))
      render()
    return
  }
  if ('history' in d) {
    state.releaseFailed = false
    state.releaseRetryAt = 0
    state.releaseSource = d.releaseSource === 'mirror' ? '5rphub.ru' : 'GitHub'
    state.checkingRelease = false
    try {
      localStorage.releaseCache = JSON.stringify(d.history)
    } catch {}
    state.releases = d.history
    state.availableVersion = d.available
    state.updateSize = d.updateSize
    state.unsigned = d.unsigned
    checkDeferred()
    updateBar()
    noticeCount()
    if (state.manualUpdateCheck) {
      state.manualUpdateCheck = false
      toast(updateNote())
    }
    if (state.page === 'settings' || (state.page === 'updates' && state.updatesTab === 'launcher'))
      render()
    return
  }

  if (d.rageSetupStage) {
    if (state.launchChecking) {
      state.rageSetupStage = d.rageSetupStage
      launchStatus()
    }
    return
  }
  if ('game' in d) {
    if (state.launchChecking && !d.game && !d.pending && !d.timedOut) return
    if (d.waitId && d.waitId === state.cancelledWait) return
    if (d.cancelled) {
      state.cancelledWait = d.cancelled
      state.retry = true
      toast('Ожидание отменено. Запущенные приложения остались открыты.')
    }
    const changed = state.runningEdition !== d.game || state.pendingServer !== (d.pending || '')
    const stageChanged =
      state.launchChecking ||
      state.rageInstalling !== !!d.rageInstalling ||
      state.rageRunning !== !!d.rageRunning ||
      state.gamePid !== (d.pid || 0) ||
      state.launchElapsed !== (d.elapsed || 0)
    if ((state.rageInstalling && !d.rageInstalling) || (!state.rage && !state.rageRunning && d.rageRunning)) post('scan')
    state.rageInstalling = !!d.rageInstalling
    state.rageSetupStage = ''
    state.launchChecking = false
    state.rageRunning = !!d.rageRunning
    state.gamePid = d.pid || 0
    state.launchElapsed = d.elapsed || 0
    const launchTarget = d.game && !state.runningEdition ? state.pendingServer : undefined
    state.waitId = d.waitId || ''
    state.pendingServer = d.pending || ''
    if (d.game) state.retry = false
    if (d.timedOut) {
      state.retry = true
      failure(
        'Уже 90 секунд нет активного клиента RAGE MP. Проверьте вход в игровой магазин и пути к игре.',
        'timeout',
        d.eventId,
      )
    }
    if (!d.game && state.runningEdition) {
      const last = state.lastLaunchTarget
      state.lastLaunchTarget = null
      if (last && !state.requestedExit) {
        state.reconnect = last
        toast('Игра завершена · можно повторить запуск')
      }
      state.requestedExit = false
    }
    if (launchTarget) state.lastLaunchTarget = launchTarget
    if (d.game || d.pending) state.reconnect = null
    state.runningEdition = d.game
    if (changed || stageChanged) checkDeferred()
    if (changed) document.body.classList.toggle('playing', !!d.game)
    // Only react to live changes. The first snapshot may already have GTA V running.
    if (!d.version) {
      if (changed && state.runningEdition) {
        const action = afterLaunch(localStorage)
        if (action !== 'open') post(action)
      }
      if (changed && state.page === 'profile') render()
      else if (changed || stageChanged) launchStatus()
      return
    }
  }
  if (d.error) {
    if (d.command === 'checkPaths') return pathResults(d.error)
    if (d.command === 'previousRelease') return previousResult(null, d.error)
    if (/^(repair$|recover:|install:|installAfter:)/.test(d.command)) return receive({ installError: d.error })
    if (d.command === 'focusRage') return toast(d.error)
    if (d.command?.startsWith('closeGame:')) state.requestedExit = false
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
      d.command?.startsWith('server') ? 'launch' : d.command?.startsWith('closeGame:') ? 'close' : '',
      d.eventId,
    )
  }
  if (d.started) return toast(d.started)
  if (d.list || d.offline) {
    if (!serverStatus(state, d)) {
      $('refresh').dataset.tip = 'Повторить запрос списка серверов'
      state.timings = {}
      state.measuredAt = {}
      journal('Серверы', portalMessage(state.serverIssue))
    } else {
      $('refresh').dataset.tip =
        'Обновить серверы · данные на ' + new Date(state.lastRefresh).toLocaleTimeString('ru')
      collect(d.list)
      refreshPing()
    }
    refreshHistory()
  }
  render(!!(d.list || d.offline) && ['settings', 'updates'].includes(state.page))
}

export { receive }
