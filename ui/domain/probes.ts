export function sharedProbe(send: (id: string) => Promise<void>, now = Date.now) {
  const active = new Map<string, Promise<void>>()
  const recent = new Map<string, number>()
  return (id: string) => {
    const running = active.get(id)
    if (running) return running
    const time = now()
    for (const [server, start] of recent)
      if (time - start >= 10000 || time < start) recent.delete(server)
    if (recent.has(id)) return Promise.resolve()
    recent.set(id, time)
    const request = Promise.resolve().then(() => send(id)).catch(error => {
      recent.delete(id)
      throw error
    }).finally(() => active.delete(id))
    active.set(id, request)
    return request
  }
}
