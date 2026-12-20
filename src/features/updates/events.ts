import type { OrbitEvent } from '../../bridge/ipc.ts'
import { releaseSnapshot } from '../../domain/catalog.ts'
import type { ReleaseEntry } from './archive.ts'
import { state } from '../../core/state.ts'
import { render } from '../../core/navigation.ts'
import { toast } from '../../core/dom.ts'
import { finishHistoryRequest } from '../../bridge/commands.ts'
import { appStorage as localStorage, storedArray } from '../../core/storage.ts'
import { recordUpdate } from '../../domain/updateHistory.ts'
import { applyProgress, blocksLaunch, resetTransfer } from '../../domain/transfer.ts'
import { journal } from '../diagnostics/controller.ts'
import { previousResult } from '../diagnostics/maintenance.ts'
import { updateBar, updateNote, checkDeferred } from './releases.ts'
import { launchStatus } from '../launch/controller.ts'
import { failure, noticeCount } from '../notifications/controller.ts'

function releaseFailed(d: OrbitEvent) {
  state.releaseFailed = true
  state.releaseRetryAt = Number(d.retryAt) * 1000 || 0
  state.releaseSource = ''
  journal('Обновления', updateNote())
  state.releases ??= storedArray('releaseCache')
}

const savedCatalogs = new WeakSet<ReleaseEntry[]>()

function releaseAvailable(d: OrbitEvent, history: ReleaseEntry[]) {
  state.releaseFailed = false
  state.releaseRetryAt = 0
  state.releaseSource = d.releaseSource === 'mirror' ? '5rphub.ru' : 'GitHub'
  const next = releaseSnapshot(state.releases, history)
  if (!savedCatalogs.has(next)) {
    try {
      localStorage.releaseCache = JSON.stringify(next)
      savedCatalogs.add(next)
    } catch { /* Use the live catalog now and retry persistence on the next check. */ }
  }
  state.releases = next
  state.availableVersion = d.available ?? ''
  state.updateSize = d.updateSize ?? null
  state.unsigned = !!d.unsigned
  checkDeferred()
  updateBar()
  noticeCount()
}

function finishCheck(d: OrbitEvent) {
  finishHistoryRequest()
  state.checkingRelease = false
  if (d.releaseError || !d.history) releaseFailed(d)
  else releaseAvailable(d, d.history)
  if (state.manualUpdateCheck) toast(updateNote())
  state.manualUpdateCheck = false
  if (state.page === 'settings' || (state.page === 'updates' && state.updatesTab === 'launcher'))
    render()
}

function finishTransfer(d: OrbitEvent) {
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
    else failure(d.installError || d.error || 'Не удалось установить обновление', 'install')
  }
  launchStatus()
  updateBar()
  if (state.page === 'settings') render()
}

function hasProgress(data: OrbitEvent): data is OrbitEvent & { progress: number } {
  return typeof data.progress === 'number'
}

// Return true only for standalone update events. A startup snapshot can also
// contain release notes, which the main dispatcher handles alongside the game.
export function receiveUpdate(d: OrbitEvent) {
  if (d.previousPatch || d.previousError || (d.error && d.command === 'previousRelease')) {
    previousResult(d.previousPatch ?? '', d.previousError || d.error, d.localBackup)
  } else if (d.error && d.command?.startsWith('cancelDownload:')) {
    if (state.cancelling && d.command === 'cancelDownload:' + state.downloadId) {
      state.cancelling = false
      updateBar()
      toast('Не удалось отменить загрузку. Попробуйте ещё раз.')
    }
  } else if (hasProgress(d)) {
    const locked = blocksLaunch(state)
    if (!applyProgress(state, d)) return true
    if (locked !== blocksLaunch(state)) launchStatus()
    updateBar(performance.now())
  } else if (d.downloadCancelled && (blocksLaunch(state) || state.updatePhase === 'verify')) {
    // The native downloader seals cancellation before verifying the file.
    return true
  } else if (d.installDeferred || 'integrity' in d || d.installError || d.downloadCancelled ||
    (d.error && /^(repair$|recover:|install:|installAfter:)/.test(d.command ?? ''))) {
    finishTransfer(d)
  } else if (d.releaseError || 'history' in d) {
    finishCheck(d)
  } else return false
  return true
}
