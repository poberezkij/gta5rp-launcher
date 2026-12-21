import type { Server } from './model.ts'
import { dialog, popup, toast } from '../../core/dom.ts'
import { runtime } from '../../core/runtime.ts'
import { num } from '../../core/format.ts'
import { savePreference, storedArray } from '../../core/storage.ts'
import { post } from '../../bridge/commands.ts'
import { serverState } from './state.ts'
import { windowState } from '../../core/windowState.ts'
import { reached } from '../../domain/serverInsights.ts'
import { hasFreshServers } from '../../domain/serverFreshness.ts'

const targets = new Map<string, number>()
function readTargets() {
  targets.clear()
  const saved = storedArray('slotThresholds')
  for (const id of storedArray('watchSlots')) {
    const value = saved.find(s => s?.id === id)?.count
    targets.set(id, value != null && Number.isSafeInteger(value) && value > 0 ? value : 1)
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

export function checkSlots(list: readonly Server[]) {
  if (!hasFreshServers(serverState) || list !== serverState.servers) return
  if (!initialized) readTargets()
  const freed: string[] = []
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
  if (windowState.inTray) {
    const message = 'slotsFree:' + freed.slice(0, 8).join(',')
    delivery = delivery.then(() => post(message))
  }
  // Persist the consumed targets now, but disarm native notifications only after delivery.
  syncWatch()
  return delivery
}

export const threshold = (id: string) => targets.get(id)

export function configureSlots(item: Server, remaining?: number) {
  const editor = runtime.serversUi.slotEditor({
    active: threshold(item.id),
    max: item.max || 100000,
    remaining,
    save(count?: number) {
      if (count != null) {
        const current = serverState.servers.find(s => s.id === item.id)
        const limit = current?.max || item.max || 100000
        if (!Number.isSafeInteger(count) || count < 1 || count > limit)
          return 'Укажите целое число от 1 до ' + limit
        if (hasFreshServers(serverState) && current && reached(current, count)) {
          if (current.players === 0) return 'На сервере уже свободны все места.'
          return 'Уже свободно мест ' + num(current.max - current.players) + '. Укажите больше.'
        }
        targets.set(item.id, count)
      } else targets.delete(item.id)
      syncWatch()
      dialog.close()
      runtime.serversUi.threshold(item.id, count)
      return undefined
    },
  })
  popup(item.name + ' · Свободные места', [editor])
  editor.querySelector('input')?.select()
}
