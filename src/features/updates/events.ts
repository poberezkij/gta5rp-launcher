import type { OrbitEvent } from '../../bridge/ipc.ts'
import type { ReleaseEntry } from './archive.ts'
import { windowState } from '../../core/windowState.ts'
import {
  updates, applyReleaseHistory, completeReleaseCheck, failReleaseCheck,
  receiveProgress, cancellationFailed, endTransfer,
} from './state.ts'
import { render } from '../../core/navigation.ts'
import { toast } from '../../core/dom.ts'
import { finishHistoryRequest } from '../../bridge/commands.ts'
import { appStorage as localStorage, storedArray } from '../../core/storage.ts'
import { recordUpdate } from '../../domain/updateHistory.ts'
import { blocksLaunch } from '../../domain/transfer.ts'
import { journal } from '../diagnostics/controller.ts'
import { previousResult } from '../diagnostics/maintenance.ts'
import { updateBar, updateNote, checkDeferred } from './releases.ts'
import { launchStatus } from '../launch/controller.ts'
import { failure, noticeCount } from '../notifications/controller.ts'

function releaseFailed(d: OrbitEvent) {
  failReleaseCheck(d.retryAt, updates.releases ?? storedArray('releaseCache'))
  journal('Обновления', updateNote())
}

const savedCatalogs = new WeakSet<ReleaseEntry[]>()

function releaseAvailable(d: OrbitEvent, history: ReleaseEntry[]) {
  const next = applyReleaseHistory(history, d)
  if (!savedCatalogs.has(next)) {
    try {
      localStorage.releaseCache = JSON.stringify(next)
      savedCatalogs.add(next)
    } catch { /* Use the live catalog now and retry persistence on the next check. */ }
  }
  checkDeferred()
  updateBar()
  noticeCount()
}

function finishCheck(d: OrbitEvent) {
  finishHistoryRequest()
  const manual = completeReleaseCheck()
  if (d.releaseError || !d.history) releaseFailed(d)
  else releaseAvailable(d, d.history)
  if (manual) toast(updateNote())
  if (windowState.page === 'settings' || (windowState.page === 'updates' && updates.updatesTab === 'launcher'))
    render()
}

function finishTransfer(d: OrbitEvent) {
  endTransfer(d)
  if (d.installDeferred) {
    toast(d.packageReady ? 'Обновление скачано. Установим после выхода из игры.' : 'Обновление подождёт до выхода из игры.')
    // The game can exit before the native event reaches this window.
    setTimeout(checkDeferred, 3000)
  } else if ('integrity' in d) {
    toast(updates.integrity)
  } else {
    if (!window.orbitPreview) recordUpdate(localStorage, '', d.downloadCancelled ? 'cancelled' : 'failed')
    if (d.downloadCancelled) toast('Загрузка отменена')
    else failure(d.installError || d.error || 'Не удалось установить обновление', 'install')
  }
  launchStatus()
  updateBar()
  if (windowState.page === 'settings') render()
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
    if (cancellationFailed(d.command.slice('cancelDownload:'.length))) {
      updateBar()
      toast('Не удалось отменить загрузку. Попробуйте ещё раз.')
    }
  } else if (hasProgress(d)) {
    const locked = blocksLaunch(updates)
    if (!receiveProgress(d)) return true
    if (locked !== blocksLaunch(updates)) launchStatus()
    updateBar(performance.now())
  } else if (d.downloadCancelled && (blocksLaunch(updates) || updates.updatePhase === 'verify')) {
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
