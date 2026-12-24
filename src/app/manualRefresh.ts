import { writable } from 'svelte/store'
import { post } from '../bridge/commands.ts'
import { toast } from '../core/dom.ts'

// Dispatch acknowledges the request. The feed event (or timeout) ends the busy state,
// even if navigation has replaced the button that started the request.
function manualRefresh(command: 'refresh' | 'devRefresh', label: string) {
  const busy = writable(false)
  let userWaiting = false
  let timer: ReturnType<typeof setTimeout> | undefined

  function finish() {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
    userWaiting = false
    busy.set(false)
  }
  function request(manual: boolean) {
    // A click can join a background request without starting a second one.
    if (manual) {
      userWaiting = true
      busy.set(true)
    }
    if (timer !== undefined) return
    timer = setTimeout(() => {
      if (userWaiting) toast('Не удалось обновить ' + label + '. Повторите попытку.')
      finish()
    }, 30_000)
    void post(command)
  }
  return { subscribe: busy.subscribe, start: () => request(true), background: () => request(false), finish }
}

export const serverRefresh = manualRefresh('refresh', 'список серверов')
export const blogRefresh = manualRefresh('devRefresh', 'журнал')
