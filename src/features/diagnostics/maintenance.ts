import type { OrbitEvent } from '../../bridge/ipc.ts'
import type { DialogModel } from './model.ts'
import { $, dialog } from '../../core/dom.ts'
import { cancel, showDialog } from '../settings/view.ts'
import { launch } from '../launch/session.ts'
import { windowState } from '../../core/windowState.ts'
import { updates } from '../updates/state.ts'
import { post } from '../../bridge/commands.ts'
import { preferredEdition } from '../launch/select.ts'
import { gameForServer, launchChecks, storeCheck } from '../../domain/launch.ts'
import { startMaintenance } from '../updates/releases.ts'

type PathView = Omit<Extract<DialogModel, { kind: 'paths' }>, 'kind'>

function focusResult() {
  const summary = dialog.querySelector<HTMLElement>('#pathChecks p')
  if (!summary) return
  dialog.scrollTop = 0
  summary.tabIndex = -1
  summary.focus({ preventScroll: true })
}

function restoreFocus() {
  if (dialog.open || windowState.page !== 'settings' || document.activeElement !== document.body) return
  document.querySelector<HTMLElement>('#settings-game .checkPaths')?.focus({ preventScroll: true })
}

function paths(view: PathView) {
  showDialog('Проверка запуска', { kind: 'paths', ...view })
  focusResult()
}

let request = 0
let pending: { id: string; timer: ReturnType<typeof setTimeout> } | undefined

function cancelCheck() {
  if (pending) clearTimeout(pending.timer)
  pending = undefined
  dialog.removeEventListener('close', closed)
}

function closed() {
  if (!dialog.open) cancelCheck()
}

function failed(text: string) {
  cancelCheck()
  if (dialog.open && $('pathChecks')) paths({ text, button: { label: 'Повторить', click: checkPaths } })
}

export function checkPaths() {
  cancelCheck()
  if (document.activeElement?.classList.contains('checkPaths'))
    dialog.addEventListener('close', restoreFocus, { once: true })
  paths({ text: 'Проверяем файлы GTA V, RAGE MP и игровых магазинов на этом компьютере…' })
  const id = String(++request)
  const timer = setTimeout(() => {
    if (pending?.id === id) failed('Проверка заняла слишком много времени. Проверьте подключение диска и повторите попытку.')
  }, 20_000)
  pending = { id, timer }
  dialog.addEventListener('close', closed)
  void post('checkPaths:' + id)
}

// Discard an obsolete scan before it can replace the selected edition or game paths.
export function skipPathResult(event: OrbitEvent) {
  if (event.error && (event.command === 'checkPaths' || event.command?.startsWith('checkPaths:'))) {
    if (pending && event.command === 'checkPaths:' + pending.id)
      failed('Не удалось проверить компоненты игры. Повторите попытку.')
    return true
  }
  if (!event.checkedPaths && event.pathRequest === undefined) return false
  if (!pending || event.pathRequest !== pending.id) return true
  cancelCheck()
  if (!dialog.open || !$('pathChecks')) return true
  if (!event.checkedPaths || !event.games) {
    failed('Не удалось получить результаты проверки. Повторите попытку.')
    return true
  }
  return false
}

export function pathResults({ gameDiagnostics, stores }: OrbitEvent) {
  if (!dialog.open || !$('pathChecks')) return
  const preferred = preferredEdition()
  const selected = gameForServer(launch.games, preferred)
  if (gameDiagnostics) {
    showDialog('Проверка запуска', {
      kind: 'game',
      report: { diagnostics: gameDiagnostics, running: stores,
        selected: preferred || selected?.edition || '', repair: launch.rageRepair },
      select(command) {
        dialog.close()
        void post(command)
      },
      retry: checkPaths,
      close: () => dialog.close(),
    })
    focusResult()
    return
  }

  // Isolated previews and older path responses lack file-level diagnostics.
  let text = 'Файлы для запуска через RAGE MP найдены.'
  if (!selected) text = 'Выберите папку с GTA5.exe (Legacy) или GTA5_Enhanced.exe (Enhanced). Путь можно посмотреть в свойствах игры в магазине.'
  else if (launch.rageRepair) text = 'Восстановите RAGE MP в панели запуска или выберите другую папку.'
  else if (!launch.rage) text = 'Нажмите «Играть», чтобы установить RAGE MP, или укажите готовый клиент.'
  const checks: NonNullable<PathView['checks']> = launchChecks(launch, selected, preferred).map(({ name, ok, file, command }) => ({
    name, ok,
    detail: ok || (launch.rageRepair && command === 'pickRage') ? file : 'Не найдено · ' + file,
    pick: ok ? undefined : () => {
      dialog.close()
      post(command)
    },
  }))
  checks.push(storeCheck(selected, stores))
  paths({ text, checks, button: { label: 'Готово', click: () => dialog.close() } })
}

function confirm(label: string, command: string) {
  return { label, primary: true, click() {
    dialog.close()
    startMaintenance(command)
  } }
}

export function confirmRepair() {
  showDialog('Проверить и восстановить лаунчер?', {
    kind: 'notice',
    text: 'Сверим файл с подписанным выпуском' + (updates.version ? ' ' + updates.version : '') + '. Если он повреждён, скачаем его заново и перезапустим лаунчер.',
    note: 'Избранное и настройки сохранятся. Файлы игры останутся без изменений.',
    actions: [confirm('Проверить и восстановить', 'repair'), cancel],
  })
}

export function findPrevious() {
  showDialog('Восстановление лаунчера', {
    kind: 'notice', id: 'previousLookup',
    text: 'Проверяем резервную копию. Если она недоступна, поищем выпуск в сети…',
    actions: [cancel],
  })
  post('previousRelease')
}

export function previousResult(version: string, error?: string, local = false) {
  if (!dialog.open || !$('previousLookup')) return
  if (error) return showDialog('Не удалось подобрать версию', {
    kind: 'notice', text: error,
    actions: [
      { label: 'Повторить', click: findPrevious },
      { label: 'Архив версий', click: () => post('releaseArchive') },
    ],
  })
  showDialog('Вернуться к версии ' + version + '?', {
    kind: 'notice',
    text: local
      ? 'Подпись и файл резервной копии проверены. Восстановление пройдёт без интернета.'
      : 'Проверенной копии на этом ПК нет. Лаунчер скачает предыдущий подписанный выпуск.',
    note: 'Лаунчер перезапустится. Настройки и избранное сохранятся.',
    actions: [confirm(local ? 'Восстановить с компьютера' : 'Скачать и восстановить',
      (local ? 'recover:local:' : 'recover:') + version), cancel],
  })
}
