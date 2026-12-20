import { appStorage as localStorage, preference, savePreference } from '../../core/storage.ts'
import { downloading, startTransfer } from '../../domain/transfer.ts'
import { canDefer, deferredReady, launchInProgress, recordUpdate, transferLabel } from '../../domain/updateHistory.ts'
import { changes } from '../../domain/changelog.ts'
import { post, requestHistory } from '../../bridge/commands.ts'
import { state } from '../../core/state.ts'
import { render } from '../../core/navigation.ts'
import { runtime } from '../../core/runtime.ts'
import { $, dialog, popup, toast, whenWindowReady } from '../../core/dom.ts'

function syncReleaseMonitor() {
  const enabled = localStorage.check !== 'false'
  void post(enabled ? 'watchReleases' : 'stopReleases')
  if (enabled && !window.startInTray) checkUpdates()
}
function checkUpdates(manual = false) {
  if (state.updateProgress !== null) {
    if (manual) toast('Дождитесь завершения обновления')
    return
  }
  if (state.checkingRelease) return
  state.manualUpdateCheck = manual
  state.checkingRelease = true
  requestHistory(manual)
  if (state.page === 'settings' || (state.page === 'updates' && state.updatesTab === 'launcher')) render()
}
function beginUpdate(offered: string, deferred = false) {
  if (!offered || offered !== state.availableVersion || state.updateProgress !== null) {
    toast('Список обновлений изменился. Проверьте доступную версию.')
    return
  }
  if (!window.orbitPreview && state.heldVersion !== offered) recordUpdate(localStorage, offered, 'pending')
  startMaintenance((deferred ? 'installAfter:' : 'install:') + offered)
}

export function startMaintenance(command: string) {
  if (state.updateProgress !== null) return toast('Дождитесь завершения обновления')
  state.afterGame = ''
  state.heldVersion = ''
  state.integrity = ''
  startTransfer(state, command)
  updateBar()
  if (state.page === 'settings') render()
  void post(command)
}

export function cancelDeferred() {
  if (state.heldVersion) {
    void post('cancelDeferred')
    if (!window.orbitPreview) recordUpdate(localStorage, '', 'cancelled')
  }
  state.afterGame = ''
  state.heldVersion = ''
  updateBar()
}

export function checkDeferred() {
  if (!state.afterGame) return
  if (state.afterGame !== state.availableVersion) {
    cancelDeferred()
    toast('Выпуск изменился. Выберите обновление заново.')
  } else if (deferredReady(state)) beginUpdate(state.afterGame, true)
}

export function canCancelDownload() {
  return downloading(state)
}

let cancellation: { id: string; timer: ReturnType<typeof setTimeout> } | undefined

function clearCancellation() {
  if (cancellation) clearTimeout(cancellation.timer)
  cancellation = undefined
}

export function cancelDownload() {
  if (!canCancelDownload() || state.cancelling) return
  clearCancellation()
  const id = state.downloadId
  state.cancelling = true
  // A successful dispatch only acknowledges the command. If the result is
  // lost, allow another request for this download, never a parallel install.
  const timer = setTimeout(() => {
    if (cancellation?.timer !== timer) return
    cancellation = undefined
    if (state.downloadId !== id || !state.cancelling || !canCancelDownload()) return
    state.cancelling = false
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
  if (cancellation && (!state.cancelling || state.downloadId !== cancellation.id || !canCancelDownload()))
    clearCancellation()
  const offered = state.availableVersion
  const transfer = state.updateProgress === null ? null : transferLabel(state)
  runtime?.updatesUi.bar({
    available: offered,
    afterGame: state.afterGame,
    progress: state.updateProgress,
    sampledAt: lastSample,
    progressText: transfer?.text,
    detail: transfer?.detail,
    source: state.downloadSource,
    cancelling: state.cancelling,
    canCancel: canCancelDownload(),
    cancel: cancelDownload,
    open: () => showRelease(offered),
  })
}

export function showRelease(offered: string) {
  const release = state.releases?.find(row => row.tag === 'v' + offered)
  const panel = runtime.updatesUi.prompt({
    ...changes(release?.body || ''),
    installed: state.version,
    offered,
    size: state.updateSize ?? undefined,
    isDeferred: state.afterGame === offered,
    held: state.heldVersion === offered,
    canDefer: canDefer(state, offered),
    launching: launchInProgress(state),
    running: !!state.runningEdition,
    close: () => dialog.close(),
    cancel: () => {
      cancelDeferred()
      dialog.close()
      toast('Отложенная установка отменена')
    },
    defer: () => {
      dialog.close()
      if (!canDefer(state, offered)) return toast('Статус изменился. Откройте обновление ещё раз.')
      state.afterGame = offered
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
  const deadline = new Date(state.releaseRetryAt)
  if (deadline.getTime() > Date.now())
    return 'Лимит запросов GitHub · повторите после ' + deadline.toLocaleTimeString('ru-RU')
  return 'Не удалось проверить обновления'
}

function updateNote() {
  if (state.updateProgress !== null) return 'Обновление…'
  if (state.checkingRelease) return 'Проверяем обновления…'
  if (state.releaseFailed) return releaseErrorNote()
  if (!state.releases) return 'Проверка ещё не выполнялась'
  if (!state.releases.length) return 'Нет данных об обновлениях'
  if (state.unsigned) return 'Новый выпуск без проверенной подписи'
  return state.availableVersion ? 'Доступна версия ' + state.availableVersion : 'Установлена актуальная версия'
}

export { checkUpdates, syncReleaseMonitor, updateBar, updateNote }

export function whatsNew(notes: string) {
  if (preference('seenNotes') === state.version) return
  function show() {
    if (preference('seenNotes') === state.version) return
    const panel = runtime.updatesUi.prompt({
      ...changes(notes), installed: state.version, close: () => dialog.close(),
    })
    popup('Что нового в ' + state.version, [panel])
    savePreference('seenNotes', state.version)
  }
  setTimeout(() => whenWindowReady(show), 1000)
}
