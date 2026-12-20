interface Activity {
  inTray: boolean
  runningEdition: string
  pendingServer: string
  gameStarting: boolean
  launchChecking: boolean
  rageInstalling: boolean
}

// Slot alerts are user-requested. They need server counts, never latency probes.
export function allowBackgroundRefresh(s: Activity, hidden: boolean, focused: boolean) {
  return !hidden && !s.inTray && !s.pendingServer && !s.gameStarting &&
    !s.launchChecking && !s.rageInstalling && (!s.runningEdition || focused)
}

export function sharedProbe(send: (id: string) => Promise<void>, now = Date.now) {
  const active = new Map<string, Promise<void>>()
  const queued: Array<() => void> = []
  let slots = 3
  async function run(id: string) {
    if (slots) slots--
    else await new Promise<void>(resolve => queued.push(resolve))
    try {
      await send(id)
    } finally {
      const next = queued.shift()
      if (next) next()
      else slots++
    }
  }
  const recent = new Map<string, number>()
  return (id: string) => {
    const running = active.get(id)
    if (running) return running
    const time = now()
    for (const [server, start] of recent)
      if (time - start >= 10000 || time < start) recent.delete(server)
    if (recent.has(id)) return Promise.resolve()
    recent.set(id, time)
    const request = Promise.resolve().then(() => run(id)).catch(error => {
      recent.delete(id)
      throw error
    }).finally(() => active.delete(id))
    active.set(id, request)
    return request
  }
}
