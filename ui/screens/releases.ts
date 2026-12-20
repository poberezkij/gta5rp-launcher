import { appStorage as localStorage, preference, savePreference } from '../core/storage.ts'
import { startTransfer } from '../domain/transfer.ts'
import { canDefer, deferredReady, launchInProgress, recordUpdate, transferLabel } from '../domain/updateHistory.ts'
import { changes } from '../domain/changelog.ts'
import { post, requestHistory } from '../core/bridge.ts'
import { state } from '../core/state.ts'
import { render } from '../core/navigation.ts'
import { runtime } from '../core/runtime.ts'
import { $, dialog, popup, toast, whenWindowReady } from '../core/dom.ts'

function syncReleaseMonitor() {
  const enabled = localStorage.check !== 'false'
  void post(enabled ? 'watchReleases' : 'stopReleases')
  if (enabled && !window.startInTray) checkUpdates()
}
function checkUpdates(manual = false) {
  if (state.updateProgress !== null || state.checkingRelease) return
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
  return !!state.downloadId && state.updateProgress !== null && state.updateProgress < 100
}

export function cancelDownload() {
  if (!canCancelDownload() || state.cancelling) return
  state.cancelling = true
  void post('cancelDownload:' + state.downloadId)
  updateBar()
}

function updateBar() {
  const offered = state.availableVersion
  const transfer = state.updateProgress === null ? null : transferLabel(state)
  runtime?.updatesUi.bar({
    available: offered,
    afterGame: state.afterGame,
    progress: state.updateProgress,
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
function updateNote() {
  if (state.updateProgress !== null) return 'Обновление…'
  if (state.checkingRelease) return 'Проверяем обновления…'
  if (state.releaseFailed) {
    if (state.releaseRetryAt > Date.now()) {
      const time = new Date(state.releaseRetryAt).toLocaleTimeString('ru-RU')
      return 'Лимит запросов GitHub · повторите после ' + time
    }
    return 'Не удалось проверить обновления'
  }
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
