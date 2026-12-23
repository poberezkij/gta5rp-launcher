import { writable } from 'svelte/store'
import { post } from '../bridge/commands.ts'
import { toast } from '../core/dom.ts'

// Dispatch acknowledges the request. The feed event (or timeout) ends the busy state,
// even if navigation has replaced the button that started the request.
function manualRefresh(command: 'refresh' | 'devRefresh', label: string) {
  const busy = writable(false)
  let timer: ReturnType<typeof setTimeout> | undefined

  function finish() {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
    busy.set(false)
  }
  function start() {
    if (timer !== undefined) return
    timer = setTimeout(() => {
      finish()
      toast('Не удалось обновить ' + label + '. Повторите попытку.')
    }, 30_000)
    busy.set(true)
    void post(command)
  }
  return { subscribe: busy.subscribe, start, finish }
}

export const serverRefresh = manualRefresh('refresh', 'список серверов')
export const blogRefresh = manualRefresh('devRefresh', 'журнал')
