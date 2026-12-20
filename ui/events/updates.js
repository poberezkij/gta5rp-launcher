import { state } from '../core/state.js'
import { render } from '../core/navigation.js'
import { toast } from '../core/dom.js'
import { finishHistoryRequest } from '../core/bridge.js'
import { appStorage as localStorage, storedArray } from '../core/storage.js'
import { recordUpdate } from '../domain/updateHistory.ts'
import { applyProgress, blocksLaunch, resetTransfer } from '../domain/transfer.ts'
import { journal } from '../screens/diagnostics.js'
import { previousResult } from '../screens/maintenance.js'
import { updateBar, updateNote, checkDeferred } from '../screens/releases.js'
import { launchStatus } from '../shell/launch.js'
import { failure, noticeCount } from '../shell/notifications.js'

function releaseFailed(d) {
  state.releaseFailed = true
  state.releaseRetryAt = Number(d.retryAt) * 1000 || 0
  state.releaseSource = ''
  journal('Обновления', updateNote())
  if (!state.releases)
    state.releases = storedArray('releaseCache').filter(
      (x) => typeof x?.tag === 'string' && typeof x.date === 'string' && typeof x.body === 'string',
    )
}

function releaseAvailable(d) {
  state.releaseFailed = false
  state.releaseRetryAt = 0
  state.releaseSource = d.releaseSource === 'mirror' ? '5rphub.ru' : 'GitHub'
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
}

function finishCheck(d) {
  finishHistoryRequest()
  state.checkingRelease = false
  if (d.releaseError) releaseFailed(d)
  else releaseAvailable(d)
  if (state.manualUpdateCheck) toast(updateNote())
  state.manualUpdateCheck = false
  if (state.page === 'settings' || (state.page === 'updates' && state.updatesTab === 'launcher'))
    render()
}

function finishTransfer(d) {
  resetTransfer(state)
  if (d.installDeferred) {
    state.heldVersion = state.afterGame = d.installDeferred
    toast(d.packageReady ? 'Обновление скачано. Установим после выхода из игры.' : 'Обновление подождёт до выхода из игры.')
    // The game can exit before the native event reaches this window.
    setTimeout(checkDeferred, 3000)
  } else if ('integrity' in d) {
    state.integrity = 'Файл проверен. Восстановление не требуется.'
    toast(state.integrity)
  } else {
    if (!window.orbitPreview) recordUpdate(localStorage, '', d.downloadCancelled ? 'cancelled' : 'failed')
    if (d.downloadCancelled) toast('Загрузка отменена')
    else failure(d.installError || d.error, 'install')
  }
  launchStatus()
  updateBar()
  if (state.page === 'settings') render()
}

// Return true only for standalone update events. A startup snapshot can also
// contain release notes, which the main dispatcher handles alongside the game.
export function receiveUpdate(d) {
  if (d.previousPatch || d.previousError || (d.error && d.command === 'previousRelease')) {
    previousResult(d.previousPatch, d.previousError || d.error, d.localBackup)
  } else if (d.error && d.command?.startsWith('cancelDownload:')) {
    if (state.cancelling && d.command === 'cancelDownload:' + state.downloadId) {
      state.cancelling = false
      updateBar()
      toast('Не удалось отменить загрузку. Попробуйте ещё раз.')
    }
  } else if ('progress' in d) {
    const locked = blocksLaunch(state)
    applyProgress(state, d)
    if (locked !== blocksLaunch(state)) launchStatus()
    updateBar()
  } else if (d.installDeferred || 'integrity' in d || d.installError || d.downloadCancelled ||
    (d.error && /^(repair$|recover:|install:|installAfter:)/.test(d.command))) {
    finishTransfer(d)
  } else if (d.releaseError || 'history' in d) {
    finishCheck(d)
  } else return false
  return true
}
