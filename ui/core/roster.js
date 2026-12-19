import { rosterPage } from './bridge.js'
import { validPage } from '../domain/roster.js'

export const sections = ['leaders', 'administration', 'leaders/history']
const requests = new Map()
const recent = new Map()

export async function readRoster(server, section, offset = 0, force = false) {
  const key = 'hub.v1.' + server + '.' + section
  const id = key + '.' + offset
  if (requests.has(id)) return requests.get(id)
  const previous = recent.get(key)
  if (!force && !offset && previous && Date.now() - previous.time < 60000) return previous
  const task = rosterPage(server, section, offset).then(page => {
    if (!validPage(page, server, section, offset)) throw Error('Invalid Hub response')
    const result = { page, time: Date.now() }
    if (!offset) {
      recent.set(key, result)
      try { localStorage.setItem(key, JSON.stringify(result)) } catch {}
    }
    return result
  }).catch(() => {
    if (!offset) {
      try {
        const saved = previous || JSON.parse(localStorage.getItem(key))
        if (Number.isFinite(saved?.time) && validPage(saved.page, server, section))
          return { ...saved, cached: true }
      } catch {}
    }
    return { error: true }
  }).finally(() => requests.delete(id))
  requests.set(id, task)
  return task
}
