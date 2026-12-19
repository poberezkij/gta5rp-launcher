import { button, dialog, icon, node, popup, toast } from '../core/dom.js'
import { num } from '../core/format.js'
import { savePreference, storedArray } from '../core/storage.js'
import { post } from '../core/bridge.js'
import { state } from '../core/state.js'
import { reached } from '../domain/serverInsights.js'

const targets = new Map()
function readTargets() {
  targets.clear()
  const saved = storedArray('slotThresholds')
  for (const id of storedArray('watchSlots')) {
    const value = saved.find(s => s?.id === id)?.count
    targets.set(id, Number.isSafeInteger(value) && value > 0 ? value : 1)
  }
}
let initialized = false
let delivery = Promise.resolve()
export async function initializeSlots() {
  readTargets()
  initialized = true
  if (targets.size) await post('watchSlots')
}

function syncWatch() {
  savePreference('watchSlots', JSON.stringify([...targets.keys()]))
  savePreference('slotThresholds', JSON.stringify([...targets].map(([id, count]) => ({ id, count }))))
  const command = targets.size ? 'watchSlots' : 'stopSlots'
  delivery = delivery.then(() => post(command))
}

export function checkSlots(list) {
  if (!initialized) readTargets()
  const freed = []
  for (const item of list) {
    if (!reached(item, targets.get(item.id))) continue
    freed.push(item.id)
    targets.delete(item.id)
    const alert = {
      title: item.name + ' · свободно мест ' + num(item.max - item.players),
      date: new Date().toISOString(),
      id: 'slot-' + item.id + '-' + Date.now(),
      server: item.id,
    }
    savePreference('slotAlerts', JSON.stringify([alert, ...storedArray('slotAlerts')].slice(0, 5)))
    toast(alert.title)
  }
  if (!freed.length) return
  if (state.inTray) {
    const message = 'slotsFree:' + freed.slice(0, 8).join(',')
    delivery = delivery.then(() => post(message))
  }
  // Persist the consumed targets now, but disarm native notifications only after delivery.
  syncWatch()
  return delivery
}

export const watching = id => targets.has(id)

export function watchButton(item, refresh, load) {
  const active = targets.get(item.id)
  const remaining = load?.remaining
  const title = active ? 'Порог уведомления · ' + num(active) : 'Настроить уведомление о местах'
  const label = remaining == null ? '—' : remaining ? num(remaining) : 'Мест нет'
  const bell = button(label, () => {
    const panel = node('div', '', 'slotEditor')
    const info = node('p', 'Сообщить один раз, когда будет свободно не меньше указанного числа мест. Лаунчер можно свернуть в трей.')
    const line = node('label', 'Свободных мест')
    const field = node('input')
    field.type = 'number'
    field.min = '1'
    field.max = String(item.max || 100000)
    field.step = '1'
    field.required = true
    field.value = String(active || Math.min(Number(field.max), (remaining || 0) + 1))
    line.append(field)
    const actions = node('div', '', 'slotActions')
    const message = node('small')
    message.setAttribute('role', 'status')
    function finish() {
      syncWatch()
      dialog.close()
      refresh()
    }
    const save = button('Уведомить', () => {
      const current = state.servers.find(s => s.id === item.id)
      if (!field.validity.valid || field.valueAsNumber > (current?.max || Number(field.max))) {
        message.textContent = 'Укажите целое число от 1 до ' + (current?.max || field.max)
        return
      }
      if (!state.offline && current && reached(current, field.valueAsNumber)) {
        message.textContent = 'Уже свободно мест ' + num(current.max - current.players) + '. Укажите больше.'
        return
      }
      targets.set(item.id, field.valueAsNumber)
      finish()
    }, 'slotSave')
    if (active) actions.append(button('Снять уведомление', () => { targets.delete(item.id); finish() }))
    actions.append(save)
    field.onkeydown = e => { if (e.key === 'Enter') save.click() }
    panel.append(info, line, message, actions)
    popup(item.name + ' · Свободные места', [panel])
    field.select()
  }, 'watchServer')
  bell.prepend(icon('bell'))
  bell.classList.toggle('hasRoom', !!remaining)
  bell.setAttribute('aria-pressed', String(!!active))
  bell.setAttribute('aria-label', (remaining ? 'Свободно мест ' : '') + label + ' · ' + title)
  bell.dataset.tip = title
  return bell
}
