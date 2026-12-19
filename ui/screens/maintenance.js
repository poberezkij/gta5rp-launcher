import { $, button, dialog, icon, node, popup } from '../core/dom.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { preferredEdition, selectedGame } from '../core/select.js'
import { launchChecks, storeCheck } from '../domain/launch.js'
import { startMaintenance } from './releases.js'

export function checkPaths() {
  const panel = node('div', '', 'serviceList pathChecks')
  panel.id = 'pathChecks'
  panel.setAttribute('aria-live', 'polite')
  panel.append(node('p', 'Проверяем локальные файлы…'))
  popup('Проверка запуска', [panel])
  post('checkPaths')
}

export function pathResults(error, stores) {
  const panel = $('pathChecks')
  if (!dialog.open || !panel) return
  panel.replaceChildren()
  if (error) return panel.append(node('p', error), button('Повторить', checkPaths))
  const checks = launchChecks(state, selectedGame(), preferredEdition())
  let hint = 'Файлы для запуска через RAGE MP найдены.'
  if (!selectedGame()) hint = 'Выберите папку с GTA5.exe (Legacy) или GTA5_Enhanced.exe (Enhanced). Путь можно посмотреть в свойствах игры в магазине.'
  else if (state.rageRepair) hint = 'Восстановите RAGE MP в панели запуска или выберите другую папку.'
  else if (!state.rage) hint = 'Нажмите «Играть», чтобы установить RAGE MP, или укажите готовый клиент.'
  panel.append(node('p', hint))
  for (const { name, ok, file, command } of checks) {
    const row = node('div', '', 'serviceRow')
    row.dataset.ok = String(ok)
    const copy = node('div')
    copy.append(node('b', name), node('small', ok || (state.rageRepair && command === 'pickRage') ? file : 'Не найдено · ' + file))
    row.append(icon(ok ? 'check' : 'circle-alert'), copy)
    if (!ok) {
      const choose = button('Указать', () => {
        dialog.close()
        post(command)
      })
      choose.setAttribute('aria-label', 'Указать путь к ' + name)
      row.append(choose)
    }
    panel.append(row)
  }
  const store = storeCheck(selectedGame(), stores)
  const row = node('div', '', 'serviceRow')
  const details = node('div')
  details.append(node('b', store.name), node('small', store.detail))
  row.append(icon('info'), details)
  panel.append(row, button('Готово', () => dialog.close()))
}

export function confirmRepair() {
  popup('Проверить и восстановить лаунчер?', [
    node('p', 'Сверим файл с подписанным выпуском ' + state.version + '. Если он повреждён, скачаем его заново и перезапустим лаунчер.'),
    node('small', 'Аккаунт, избранное и настройки сохранятся. Файлы игры останутся без изменений.'),
    button('Проверить и восстановить', () => {
      dialog.close()
      startMaintenance('repair')
    }, 'installRelease'),
    button('Отмена', () => dialog.close()),
  ])
}

export function findPrevious() {
  const note = node('p', 'Проверяем резервную копию. Если она недоступна, поищем выпуск в сети…')
  note.id = 'previousLookup'
  popup('Восстановление лаунчера', [note, button('Отмена', () => dialog.close())])
  post('previousRelease')
}

export function previousResult(version, error, local = false) {
  if (!dialog.open || !$('previousLookup')) return
  if (error) return popup('Не удалось подобрать версию', [
    node('p', error), button('Повторить', findPrevious), button('Архив версий', () => post('releaseArchive')),
  ])
  popup('Вернуться к версии ' + version + '?', [
    node('p', local
      ? 'Подпись и файл резервной копии проверены. Восстановление пройдёт без интернета.'
      : 'Проверенной копии на этом ПК нет. Лаунчер скачает предыдущий подписанный выпуск.'),
    node('small', 'Лаунчер перезапустится. Настройки, аккаунт и избранное сохранятся.'),
    button(local ? 'Восстановить с компьютера' : 'Скачать и восстановить', () => {
      dialog.close()
      startMaintenance((local ? 'recover:local:' : 'recover:') + version)
    }, 'installRelease'),
    button('Отмена', () => dialog.close()),
  ])
}
