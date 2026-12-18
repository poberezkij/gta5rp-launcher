import { timeSince } from './sessions.js'

// Compare the same part of each period in local time, including on DST boundaries.
export function comparePlaytime(history, now) {
  const year = now.getFullYear(), month = now.getMonth(), date = now.getDate()
  const previousMonday = new Date(year, month, date - (now.getDay() + 6) % 7 - 7)
  const weekAgo = new Date(now)
  weekAgo.setDate(date - 7)
  const monthAgo = new Date(now)
  monthAgo.setMonth(month - 1, date)
  const monthStart = new Date(year, month, 1)
  return {
    week: timeSince(history, +previousMonday, +weekAgo),
    month: timeSince(history, +new Date(year, month - 1, 1), Math.min(+monthAgo, +monthStart)),
  }
}

function dayNumber(time) {
  const d = new Date(time)
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000
}

// Work in whole local days. Midnight at the end of a session is exclusive.
export function playStreak(history, now) {
  const today = dayNumber(now)
  const days = history.filter(s => s.start < now && s.end > s.start)
    .map(s => [dayNumber(s.start), dayNumber(Math.min(+now, s.end) - 1)])
    .sort((a, b) => b[1] - a[1])
  if (!days.length || days[0][1] < today - 1) return 0
  let first = days[0][0]
  for (const [start, end] of days) {
    if (end < first - 1) break
    first = Math.min(first, start)
  }
  return days[0][1] - first + 1
}

const format = 'GTA5RP-Launcher/sessions-v1'
export const maxBytes = 1024 * 1024
const invalid = 'Проверьте файл. Нужна резервная копия истории GTA5RP Launcher.'
function session(row, now) {
  if (!row || !Number.isSafeInteger(row.start) || !Number.isSafeInteger(row.end) ||
      row.start < 0 || row.end <= row.start || row.end > now ||
      !['Legacy', 'Enhanced'].includes(row.edition) ||
      Object.keys(row).some(k => !['start', 'end', 'edition', 'server'].includes(k))) throw Error(invalid)
  const result = { start: row.start, end: row.end, edition: row.edition }
  if (row.server != null) {
    if (typeof row.server !== 'string' || !/^[\p{L}\p{M}\p{N} ._'-]{1,64}$/u.test(row.server) ||
        !row.server.trim()) throw Error(invalid)
    result.server = row.server
  }
  return result
}

export function exportHistory(history, now) {
  if (!history.length || history.length > 2000) throw Error(invalid)
  return JSON.stringify({ format, sessions: history.map(row => session(row, now)) })
}

// A newer copy of a running session can extend the existing one. Never drop local rows.
export function planRestore(text, history, now) {
  let data
  try { data = JSON.parse(text) } catch { throw Error(invalid) }
  if (data?.format !== format || !Array.isArray(data.sessions) || !data.sessions.length ||
      data.sessions.length > 2000 || Object.keys(data).length !== 2) throw Error(invalid)
  const key = row => row.edition + ':' + row.start
  const merged = new Map(history.map(row => [key(row), { ...row }]))
  if (merged.size !== history.length) throw Error('В текущей истории есть повторы. Объединение отменено.')
  const changed = new Set()
  for (const item of data.sessions) {
    const row = session(item, now)
    const previous = merged.get(key(row))
    if (previous && previous.end >= row.end) continue
    if (previous) previous.end = row.end
    else merged.set(key(row), row)
    changed.add(key(row))
  }
  if (merged.size > 2000) throw Error('После объединения будет больше 2 000 сессий. История сохранена без изменений.')
  return { changes: changed.size, sessions: [...merged.values()].sort((a,b) => b.end - a.end) }
}
