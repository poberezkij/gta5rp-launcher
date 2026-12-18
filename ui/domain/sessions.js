import { storedArray } from '../core/storage.js'
let lastTick = 0
let liveSession = null
const sessionKey = 'playHistory'
let lastSave = 0
function recordSession(playing, now = Date.now(), server) {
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
    liveSession = { start: now, end: now, edition: playing, server }
  }
  lastTick = now
  liveSession.end = now
  if (now - lastSave >= 30000) saveSession()
}
function saveSession() {
  if (!liveSession || lastSave === liveSession.end) return
  const now = (lastSave = liveSession.end)
  const history = storedArray(sessionKey).filter((s) => s?.end > 0 && s.start !== liveSession.start)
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

// Different launcher instances can observe the same game at overlapping times.
export function recentSessions(history, now) {
  const merged = []
  const latest = new Map()
  for (const row of history
    .filter(
      (s) =>
        Number.isSafeInteger(s?.start) &&
        Number.isSafeInteger(s.end) &&
        s.start >= 0 &&
        s.start < now &&
        s.end > s.start &&
        ['Legacy', 'Enhanced'].includes(s.edition),
    )
    .sort((a, b) => a.start - b.start)) {
    const previous = latest.get(row.edition)
    const end = Math.min(row.end, now)
    if (previous && previous.end >= row.start) previous.end = Math.max(previous.end, end)
    else {
      const session = { start: row.start, end, edition: row.edition }
      if (typeof row.server === 'string' && row.server) session.server = row.server
      latest.set(row.edition, session)
      merged.push(session)
    }
  }
  return merged.sort((a, b) => b.end - a.end)
}

function daysFrom(history, now, start, count) {
  return Array.from({ length: count }, (_, i) => {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)
    return { day, ms: day > now ? 0 : timeSince(history, +day, Math.min(+now, +next)) }
  })
}

export function activityDays(history, now, count) {
  const untilSunday = count === 7 || count === 14 ? (7 - now.getDay()) % 7 : 0
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + untilSunday - count + 1)
  return daysFrom(history, now, start, count)
}

export function calendarMonth(history, now, month = now) {
  const start = new Date(month.getFullYear(), month.getMonth(), 1)
  const length = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()
  return daysFrom(history, now, start, length)
}

export function totals(history, now) {
  const total = timeSince(history, 0, now)
  return [
    total,
    history.length ? total / history.length : 0,
    history.reduce((max, s) => Math.max(max, s.end - s.start), 0),
  ]
}

// Split sessions at local midnight so cross-midnight activity is counted on each day.
export function sessionsOn(history, day) {
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate())
  const end = new Date(start)
  end.setDate(start.getDate() + 1)
  return history.filter(s => s.start < +end && s.end > +start)
    .map(s => ({ ...s, start: Math.max(s.start,+start), end: Math.min(s.end,+end) }))
}

export function weeklyProgress(history, now, hours) {
  if (!Number.isInteger(hours) || hours < 1 || hours > 168) return null
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay()+6)%7)
  const played = timeSince(history, +monday, +now)
  const goal = hours * 3600000
  return { played, remaining: Math.max(0, goal-played), percent: Math.min(100, Math.floor(100*played/goal)) }
}

export function serverStats(history, now) {
  const groups = new Map()
  for (const session of history) {
    if (!session.server) continue
    if (!groups.has(session.server)) groups.set(session.server, [])
    groups.get(session.server).push(session)
  }
  return [...groups].map(([name, games]) => ({
    name, count:games.length, latest:games[0].start, ms:timeSince(games,0,now)
  })).sort((a,b) => b.ms-a.ms || b.latest-a.latest)
}
