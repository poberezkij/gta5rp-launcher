import { $, dialog, popup } from '../core/dom.js'
import { runtime } from '../core/runtime.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { preferredEdition, selectedGame } from '../core/select.js'
import { launchChecks, storeCheck } from '../domain/launch.js'
import { startMaintenance } from './releases.js'

const cancel = { label: 'Отмена', click: () => dialog.close() }
function maintenance(title, view) {
  popup(title, [runtime.settingsUi.dialog(view)])
}
function paths(view) {
  maintenance('Проверка запуска', { kind: 'paths', ...view })
}

export function checkPaths() {
  paths({ text: 'Проверяем локальные файлы…' })
  post('checkPaths')
}

export function pathResults(error, stores) {
  if (!dialog.open || !$('pathChecks')) return
  if (error) return paths({ text: error, button: { label: 'Повторить', click: checkPaths } })
  const selected = selectedGame()
  let text = 'Файлы для запуска через RAGE MP найдены.'
  if (!selected) text = 'Выберите папку с GTA5.exe (Legacy) или GTA5_Enhanced.exe (Enhanced). Путь можно посмотреть в свойствах игры в магазине.'
  else if (state.rageRepair) text = 'Восстановите RAGE MP в панели запуска или выберите другую папку.'
  else if (!state.rage) text = 'Нажмите «Играть», чтобы установить RAGE MP, или укажите готовый клиент.'
  const checks = launchChecks(state, selected, preferredEdition()).map(({ name, ok, file, command }) => ({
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

function confirm(label, command) {
  return { label, primary: true, click() {
    dialog.close()
    startMaintenance(command)
  } }
}

export function confirmRepair() {
  maintenance('Проверить и восстановить лаунчер?', {
    kind: 'notice',
    text: 'Сверим файл с подписанным выпуском ' + state.version + '. Если он повреждён, скачаем его заново и перезапустим лаунчер.',
    note: 'Избранное и настройки сохранятся. Файлы игры останутся без изменений.',
    actions: [confirm('Проверить и восстановить', 'repair'), cancel],
  })
}

export function findPrevious() {
  maintenance('Восстановление лаунчера', {
    kind: 'notice', id: 'previousLookup',
    text: 'Проверяем резервную копию. Если она недоступна, поищем выпуск в сети…',
    actions: [cancel],
  })
  post('previousRelease')
}

export function previousResult(version, error, local = false) {
  if (!dialog.open || !$('previousLookup')) return
  if (error) return maintenance('Не удалось подобрать версию', {
    kind: 'notice', text: error,
    actions: [
      { label: 'Повторить', click: findPrevious },
      { label: 'Архив версий', click: () => post('releaseArchive') },
    ],
  })
  maintenance('Вернуться к версии ' + version + '?', {
    kind: 'notice',
    text: local
      ? 'Подпись и файл резервной копии проверены. Восстановление пройдёт без интернета.'
      : 'Проверенной копии на этом ПК нет. Лаунчер скачает предыдущий подписанный выпуск.',
    note: 'Лаунчер перезапустится. Настройки и избранное сохранятся.',
    actions: [confirm(local ? 'Восстановить с компьютера' : 'Скачать и восстановить',
      (local ? 'recover:local:' : 'recover:') + version), cancel],
  })
}
