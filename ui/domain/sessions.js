import { storedArray } from '../core/storage.js'
let lastTick = 0
let liveSession = null
const sessionKey = 'playHistory'
let lastSave = 0
function recordSession(playing, now = Date.now()) {
  if (
    liveSession &&
    (!playing || liveSession.edition !== playing || now - lastTick > 15000 || now < lastTick)
  )
    saveSession()
  if (!playing) {
    lastTick = 0
    liveSession = null
    return
  }
  if (!liveSession || liveSession.edition !== playing || now - lastTick > 15000 || now < lastTick) {
    lastSave = 0
    liveSession = { start: now, end: now, edition: playing }
  }
  lastTick = now
  liveSession.end = now
  if (now - lastSave >= 30000) saveSession()
}
function saveSession() {
  if (!liveSession || lastSave === liveSession.end) return
  const now = (lastSave = liveSession.end)
  const history = storedArray(sessionKey).filter(
    (s) => s.end > now - 100 * 86400000 && s.start !== liveSession.start,
  )
  history.unshift(liveSession)
  localStorage[sessionKey] = JSON.stringify(history.slice(0, 2000))
}
function timeSince(history, from, until) {
  const intervals = history
    .filter((s) => s.end > from && s.start < until)
    .sort((a, b) => a.start - b.start)
  let total = 0,
    cursor = from
  for (const s of intervals) {
    const end = Math.min(until, s.end)
    total += Math.max(0, end - Math.max(cursor, s.start))
    cursor = Math.max(cursor, end)
  }
  return total
}
function duration(ms) {
  const minutes = Math.floor(ms / 60000)
  if (!minutes) return ms ? '< 1 мин' : '0 мин'
  return (minutes >= 60 ? Math.floor(minutes / 60) + ' ч ' : '') + (minutes % 60) + ' мин'
}

export { sessionKey, timeSince, duration, recordSession, saveSession }
