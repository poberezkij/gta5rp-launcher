import type { LauncherState } from '../core/state.ts'
import type { Server } from '../../src/features/servers/model.ts'
import { num } from './numbers.ts'
import { portalMessage } from './portalStatus.ts'

type Feed = Pick<LauncherState, 'servers' | 'offline' | 'lastRefresh' | 'savedAt' | 'serverIssue'>
export const SERVER_FRESH_MS = 180_000

export function freshSample(at: number, now: number) {
  return at > 0 && at <= now && now - at < SERVER_FRESH_MS
}

export function hasFreshServers(feed: Feed, now = Date.now()) {
  return feed.servers.length > 0 && !feed.offline && !feed.savedAt && freshSample(feed.lastRefresh, now)
}

function timestamp(at: number, now: number) {
  const date = new Date(at)
  if (!at || !Number.isFinite(date.getTime())) return ''
  const today = date.toDateString() === new Date(now).toDateString()
  return (today ? '' : date.toLocaleDateString('ru') + ' ') + date.toLocaleTimeString('ru')
}

export function serverReading(feed: Feed, now = Date.now()) {
  const fresh = hasFreshServers(feed, now)
  const previous = !fresh && !!feed.servers.length
  const snapshot = !!feed.savedAt
  const time = timestamp(feed.savedAt || feed.lastRefresh, now)
  const issue = feed.offline ? portalMessage(feed.serverIssue) : ''
  const total = fresh ? feed.servers.reduce((sum, item) => item.online ? sum + item.players : sum, 0) : undefined
  const past = (snapshot ? 'Копия' : 'Устарело') + (time ? ' · ' + time : '')
  const checked = fresh ? 'Обновлено в ' + time : previous ? past : issue || 'Обновляем…'
  const status = total !== undefined ? num(total) + ' онлайн'
    : previous ? past : issue || 'Получаем данные…'
  const compact = previous ? (snapshot ? 'Копия' : 'Было') + (time ? ' · ' + time.slice(-8) : '') : time
  return { fresh, previous, snapshot, time, total, checked, compact, status, issue }
}

export function serverCount(server: Server, snapshot = false) {
  // The disk snapshot omits the original online flag. Never infer availability from it.
  return snapshot || server.online
    ? num(server.players) + (server.max ? ' / ' + num(server.max) : '') : 'Недоступен'
}
