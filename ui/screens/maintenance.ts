import type { DialogModel } from '../../src/features/diagnostics/model.ts'
import { $, dialog } from '../core/dom.ts'
import { cancel, showDialog } from './settingsView.ts'
import { state } from '../core/state.ts'
import { post } from '../core/bridge.ts'
import { preferredEdition } from '../core/select.ts'
import { gameForServer, launchChecks, storeCheck } from '../domain/launch.ts'
import { startMaintenance } from './releases.ts'

type PathView = Omit<Extract<DialogModel, { kind: 'paths' }>, 'kind'>

function paths(view: PathView) {
  showDialog('Проверка запуска', { kind: 'paths', ...view })
}

export function checkPaths() {
  paths({ text: 'Проверяем локальные файлы…' })
  post('checkPaths')
}

export function pathResults(error?: string | null, stores?: Parameters<typeof storeCheck>[1]) {
  if (!dialog.open || !$('pathChecks')) return
  if (error) return paths({ text: error, button: { label: 'Повторить', click: checkPaths } })
  const preferred = preferredEdition()
  const selected = gameForServer(state.games, preferred)
  let text = 'Файлы для запуска через RAGE MP найдены.'
  if (!selected) text = 'Выберите папку с GTA5.exe (Legacy) или GTA5_Enhanced.exe (Enhanced). Путь можно посмотреть в свойствах игры в магазине.'
  else if (state.rageRepair) text = 'Восстановите RAGE MP в панели запуска или выберите другую папку.'
  else if (!state.rage) text = 'Нажмите «Играть», чтобы установить RAGE MP, или укажите готовый клиент.'
  const checks: NonNullable<PathView['checks']> = launchChecks(state, selected, preferred).map(({ name, ok, file, command }) => ({
    name, ok,
    detail: ok || (state.rageRepair && command === 'pickRage') ? file : 'Не найдено · ' + file,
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
    text: 'Сверим файл с подписанным выпуском ' + state.version + '. Если он повреждён, скачаем его заново и перезапустим лаунчер.',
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
