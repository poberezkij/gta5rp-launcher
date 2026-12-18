import { button, dialog, icon, node, popup, toast } from '../core/dom.js'
import { state } from '../core/state.js'
import { render } from '../core/navigation.js'
import { storedArray } from '../core/storage.js'
import { saveSession, sessionKey } from '../domain/sessions.js'
import { exportHistory, maxBytes, planRestore } from '../domain/activityInsights.js'

function active() {
  return state.runningEdition || state.pendingServer
}

function openBackup() {
  const box = node('div', '', 'historyBackup')
  const text = node('p', 'Файл JSON содержит даты и время сессий, версии игры и названия серверов. В копию входят все версии GTA V.')
  const status = node('small')
  status.setAttribute('role', 'status')
  const save = button('Сохранить копию', () => {
    try {
      saveSession()
      const rows = storedArray(sessionKey).filter(s => s?.end > s.start)
      if (!rows.length) return status.textContent = 'Пока нет сессий для сохранения.'
      const file = new Blob([exportHistory(rows, Date.now())], { type: 'application/json' })
      const link = node('a')
      link.download = 'GTA5RP-history-' + new Date().toISOString().slice(0, 10) + '.json'
      link.href = URL.createObjectURL(file)
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    } catch { status.textContent = 'Не удалось создать копию. Проверьте историю сессий.' }
  }, 'historyExport')
  save.prepend(icon('download'))
  const input = node('input')
  input.type = 'file'
  input.accept = '.json,application/json'
  input.hidden = true
  const actions = node('div', '', 'releaseActions')
  const select = button('Выбрать файл', () => input.click(), 'historySelect')
  select.prepend(icon('folder'))
  const retry = 'История изменилась. Выберите файл заново.'
  const busy = 'Для восстановления завершите игру.'
  input.onchange = async () => {
    const file = input.files[0]
    input.value = ''
    if (!file) return
    actions.replaceChildren(save, select)
    if (active()) return status.textContent = busy
    if (file.size > maxBytes) return status.textContent = 'Файл превышает 1 МБ.'
    select.disabled = true
    try {
      const json = await file.text()
      const before = localStorage.getItem(sessionKey)
      const rows = before == null ? [] : JSON.parse(before)
      if (!Array.isArray(rows)) throw Error('Не удалось прочитать текущую историю.')
      const plan = planRestore(json, rows, Date.now())
      if (!plan.changes) return status.textContent = 'Все сессии из файла уже есть в истории.'
      status.textContent = 'Новых или дополненных сессий · ' + plan.changes +
        '. Всего после объединения · ' + plan.sessions.length + '. Текущие записи сохранятся.'
      const cancel = button('Отмена', () => dialog.close())
      const confirm = button('Объединить', () => {
        if (active()) return status.textContent = busy
        if (localStorage.getItem(sessionKey) !== before) return status.textContent = retry
        try {
          localStorage.setItem(sessionKey, JSON.stringify(plan.sessions))
        } catch { return status.textContent = 'Не удалось сохранить историю. Проверьте свободное место.' }
        dialog.close()
        render()
        toast('История игры восстановлена')
      }, 'installRelease')
      actions.replaceChildren(cancel, confirm)
    } catch (error) {
      status.textContent = error instanceof SyntaxError ? 'Не удалось прочитать текущую историю.' : error.message
    } finally { select.disabled = false }
  }
  actions.append(save, select)
  box.append(text, node('p', 'Восстановление объединит сессии без повторов. Лимит истории — 2 000 записей.'), input, status, actions)
  popup('Резервная копия истории', [box])
}

export function backupButton() {
  const buttonEl = button('Резервная копия', openBackup, 'openBackup')
  buttonEl.prepend(icon('hard-drive'))
  return buttonEl
}
