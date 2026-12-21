import { appStorage as localStorage, preference, savePreference } from '../../core/storage.ts'
import { downloading } from '../../domain/transfer.ts'
import { canDefer, deferredReady, launchInProgress, recordUpdate, transferLabel } from '../../domain/updateHistory.ts'
import { changes } from '../../domain/changelog.ts'
import { post, requestHistory } from '../../bridge/commands.ts'
import { windowState } from '../../core/windowState.ts'
import { launch } from '../launch/session.ts'
import {
  updates, beginReleaseCheck, beginTransfer, clearDeferred, deferInstallation, beginCancellation, cancellationFailed,
} from './state.ts'
import { render } from '../../core/navigation.ts'
import { runtime } from '../../core/runtime.ts'
import { $, dialog, popup, toast, whenWindowReady } from '../../core/dom.ts'

function syncReleaseMonitor() {
  const enabled = localStorage.check !== 'false'
  void post(enabled ? 'watchReleases' : 'stopReleases')
  if (enabled && !window.startInTray) checkUpdates()
}
function checkUpdates(manual = false) {
  if (!beginReleaseCheck(manual)) {
    if (manual && updates.updateProgress !== null) toast('Дождитесь завершения обновления')
    return
  }
  requestHistory(manual)
  if (windowState.page === 'settings' || (windowState.page === 'updates' && updates.updatesTab === 'launcher')) render()
}
function beginUpdate(offered: string, deferred = false) {
  if (!offered || offered !== updates.availableVersion || updates.updateProgress !== null) {
    toast('Список обновлений изменился. Проверьте доступную версию.')
    return
  }
  if (!window.orbitPreview && updates.heldVersion !== offered) recordUpdate(localStorage, offered, 'pending')
  startMaintenance((deferred ? 'installAfter:' : 'install:') + offered)
}

export function startMaintenance(command: string) {
  if (!beginTransfer(command)) return toast('Дождитесь завершения обновления')
  updateBar()
  if (windowState.page === 'settings') render()
  void post(command)
}

export function cancelDeferred() {
  if (updates.heldVersion) {
    void post('cancelDeferred')
    if (!window.orbitPreview) recordUpdate(localStorage, '', 'cancelled')
  }
  clearDeferred()
  updateBar()
}

export function checkDeferred() {
  if (!updates.afterGame) return
  if (updates.afterGame !== updates.availableVersion) {
    cancelDeferred()
    toast('Выпуск изменился. Выберите обновление заново.')
  } else if (deferredReady(updates, launch)) beginUpdate(updates.afterGame, true)
}

export function canCancelDownload() {
  return downloading(updates)
}

let cancellation: { id: string; timer: ReturnType<typeof setTimeout> } | undefined

function clearCancellation() {
  if (cancellation) clearTimeout(cancellation.timer)
  cancellation = undefined
}

export function cancelDownload() {
  const id = beginCancellation()
  if (!id) return
  clearCancellation()
  // A successful dispatch only acknowledges the command. If the result is
  // lost, allow another request for this download, never a parallel install.
  const timer = setTimeout(() => {
    if (cancellation?.timer !== timer) return
    cancellation = undefined
    if (!cancellationFailed(id)) return
    updateBar()
    toast('Нет подтверждения отмены. Можно повторить запрос.')
  }, 15_000)
  cancellation = { id, timer }
  updateBar()
  void post('cancelDownload:' + id)
}

let lastSample: number | undefined

function updateBar(sampledAt?: number) {
  // A UI refresh (for example a cancellation timeout) is not new progress.
  lastSample = canCancelDownload() ? sampledAt ?? lastSample ?? performance.now() : undefined
  if (cancellation && (!updates.cancelling || updates.downloadId !== cancellation.id || !canCancelDownload()))
    clearCancellation()
  const offered = updates.availableVersion
  const transfer = updates.updateProgress === null ? null : transferLabel(updates)
  runtime?.updatesUi.bar({
    available: offered,
    afterGame: updates.afterGame,
    progress: updates.updateProgress,
    sampledAt: lastSample,
    progressText: transfer?.text,
    detail: transfer?.detail,
    source: updates.downloadSource,
    cancelling: updates.cancelling,
    canCancel: canCancelDownload(),
    cancel: cancelDownload,
    open: () => showRelease(offered),
  })
}

export function showRelease(offered: string) {
  const release = updates.releases?.find(row => row.tag === 'v' + offered)
  const panel = runtime.updatesUi.prompt({
    ...changes(release?.body || ''),
    installed: updates.version,
    offered,
    size: updates.updateSize ?? undefined,
    isDeferred: updates.afterGame === offered,
    held: updates.heldVersion === offered,
    canDefer: canDefer(updates, offered, launch),
    launching: launchInProgress(launch),
    running: !!launch.runningEdition,
    close: () => dialog.close(),
    cancel: () => {
      cancelDeferred()
      dialog.close()
      toast('Отложенная установка отменена')
    },
    defer: () => {
      dialog.close()
      if (!canDefer(updates, offered, launch)) return toast('Статус изменился. Откройте обновление ещё раз.')
      deferInstallation(offered)
      updateBar()
      toast('Установим после выхода из GTA V и RAGE MP. Оставьте лаунчер открытым.')
    },
    install: () => {
      dialog.close()
      beginUpdate(offered)
    },
  })
  popup('Обновление лаунчера', [panel])
  $('title').tabIndex = -1
  $('title').focus({ preventScroll: true })
}
export function releaseErrorNote() {
  const deadline = new Date(updates.releaseRetryAt)
  if (deadline.getTime() > Date.now())
    return 'Лимит запросов GitHub · повторите после ' + deadline.toLocaleTimeString('ru-RU')
  return 'Не удалось проверить обновления'
}

function updateNote() {
  if (updates.updateProgress !== null) return 'Обновление…'
  if (updates.checkingRelease) return 'Проверяем обновления…'
  if (updates.releaseFailed) return releaseErrorNote()
  if (!updates.releases) return 'Проверка ещё не выполнялась'
  if (!updates.releases.length) return 'Нет данных об обновлениях'
  if (updates.unsigned) return 'Новый выпуск без проверенной подписи'
  return updates.availableVersion ? 'Доступна версия ' + updates.availableVersion : 'Установлена актуальная версия'
}

export { checkUpdates, syncReleaseMonitor, updateBar, updateNote }

export function whatsNew(notes: string) {
  if (preference('seenNotes') === updates.version) return
  function show() {
    if (preference('seenNotes') === updates.version) return
    const panel = runtime.updatesUi.prompt({
      ...changes(notes), installed: updates.version, close: () => dialog.close(),
    })
    popup('Что нового в ' + updates.version, [panel])
    savePreference('seenNotes', updates.version)
  }
  setTimeout(() => whenWindowReady(show), 1000)
}
