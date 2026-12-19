export function sharedProbe(send, now = Date.now) {
  const active = new Map()
  const recent = new Map()
  return id => {
    if (active.has(id)) return active.get(id)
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
