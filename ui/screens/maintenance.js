import { $, button, dialog, icon, node, popup } from '../core/dom.js'
import { state } from '../core/state.js'
import { post } from '../core/bridge.js'
import { preferredEdition, selectedGame } from '../core/select.js'
import { launchChecks } from '../domain/launch.js'
import { startMaintenance } from './releases.js'

export function checkPaths() {
  const panel = node('div', '', 'serviceList pathChecks')
  panel.id = 'pathChecks'
  panel.setAttribute('aria-live', 'polite')
  panel.append(node('p', 'Проверяем локальные файлы…'))
  popup('Проверка запуска', [panel])
  post('checkPaths')
}

export function pathResults(error) {
  const panel = $('pathChecks')
  if (!dialog.open || !panel) return
  panel.replaceChildren()
  if (error) return panel.append(node('p', error), button('Повторить', checkPaths))
  const checks = launchChecks(state, selectedGame(), preferredEdition())
  let hint = 'Файлы для запуска через RAGE MP найдены.'
  if (!selectedGame()) hint = 'Укажите папку выбранного издания GTA V.'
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
  panel.append(button('Готово', () => dialog.close()))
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
  const note = node('p', 'Ищем предыдущий подписанный выпуск…')
  note.id = 'previousLookup'
  popup('Восстановление лаунчера', [note, button('Отмена', () => dialog.close())])
  post('previousRelease')
}

export function previousResult(version, error) {
  if (!dialog.open || !$('previousLookup')) return
  if (error) return popup('Не удалось подобрать версию', [
    node('p', error), button('Повторить', findPrevious), button('Архив версий', () => post('releaseArchive')),
  ])
  popup('Вернуться к версии ' + version + '?', [
    node('p', 'Лаунчер проверит файл и перезапустится. Настройки и избранное сохранятся.'),
    button('Вернуться к ' + version, () => {
      dialog.close()
      startMaintenance('recover:' + version)
    }, 'installRelease'),
    button('Отмена', () => dialog.close()),
  ])
}
