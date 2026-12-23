import type { Transfer } from './transfer.ts'

type Result = keyof typeof resultNames
type HistoryStore = Pick<Storage, 'getItem' | 'setItem'>
interface Attempt { version: string; at: number; result: Result }
interface Launch {
  runningEdition: string
  gameStarting: boolean
  pendingServer: string
  launchChecking: boolean
  rageInstalling: boolean
  rageRunning: boolean
}
interface Offer {
  availableVersion?: string | null
  afterGame: string
  updateProgress: number | null
}

const versionPattern = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/
export const resultNames = {
  pending: 'В процессе',
  installed: 'Установлено',
  cancelled: 'Отменено',
  failed: 'Ошибка',
  interrupted: 'Прервано',
}

function validAttempt(row: unknown): row is Attempt {
  if (!row || typeof row !== 'object') return false
  const { version, at, result } = row as Partial<Attempt>
  return typeof version === 'string' && versionPattern.test(version) &&
    typeof at === 'number' && at > 0 && Number.isFinite(new Date(at).getTime()) &&
    typeof result === 'string' && Object.hasOwn(resultNames, result)
}

export function attempts(storage: Pick<Storage, 'getItem'>): Attempt[] {
  try {
    const rows: unknown = JSON.parse(storage.getItem('updateAttempts') ?? '[]')
    return Array.isArray(rows) ? rows.filter(validAttempt).slice(0, 20) : []
  } catch { return [] }
}

export function recordUpdate(storage: HistoryStore, version: string, result: 'pending' | 'startup' | 'failed' | 'cancelled') {
  const rows = attempts(storage)
  if (result === 'pending') {
    if (!versionPattern.test(version)) return
    rows.unshift({ version, result, at: Date.now() })
  } else {
    const latest = rows[0]
    if (latest?.result !== 'pending') return
    if (result === 'startup') latest.result = latest.version === version ? 'installed' : 'interrupted'
    else if (['failed', 'cancelled'].includes(result)) latest.result = result
    else return
  }
  try { storage.setItem('updateAttempts', JSON.stringify(rows.slice(0, 20))) } catch {}
}

export function launchInProgress(s: Launch) {
  return !s.runningEdition && !!(s.gameStarting || s.pendingServer || s.launchChecking || s.rageInstalling || s.rageRunning)
}

export function canDefer(s: Offer, version: string, launch: Launch) {
  return (!!launch.runningEdition || launchInProgress(launch)) && !!version && version === s.availableVersion &&
    s.updateProgress === null && versionPattern.test(version)
}

export function deferredReady(s: Offer, launch: Launch) {
  return !!s.afterGame && s.availableVersion === s.afterGame &&
    !launch.runningEdition && !launchInProgress(launch) && s.updateProgress === null
}

const labels: Readonly<Record<string, string>> = {
  check: 'Проверяем выпуск…',
  repair: 'Проверяем лаунчер…',
  retry: 'Повтор загрузки…',
  verify: 'Проверяем файл…',
  install: 'Установка…',
  restart: 'Перезапуск…',
}

export function transferLabel(s: Transfer) {
  const phase = labels[s.updatePhase]
  if (s.cancelling) return { text: 'Отменяем…' }
  if (phase) return { text: phase, detail: s.updatePhase === 'retry' ? s.downloadSource : '' }
  const resumed = s.updatePhase === 'download' && s.updateBytes > 0 && !s.updateSpeed && !s.updateEta
  const text = (resumed ? 'Докачка ' : 'Загрузка ') + s.updateProgress + '%'
  if (!(s.downloadSize > 0)) return { text }
  const mb = (bytes: number) => (bytes / 1048576).toFixed(1).replace('.', ',')
  const size = mb(s.updateBytes) + ' из ' + mb(s.downloadSize) + ' МБ'
  const speed = s.updateSpeed > 0
    ? s.updateSpeed < 1048576 ? Math.ceil(s.updateSpeed / 1024) + ' КБ/с' : mb(s.updateSpeed) + ' МБ/с'
    : ''
  const eta = s.updateEta > 0
    ? '~' + (s.updateEta >= 60 ? Math.ceil(s.updateEta / 60) + ' мин' : s.updateEta + ' с')
    : ''
  return { text, detail: [size, speed, eta].filter(Boolean).join(' · ') }
}

// Periodic checks and retries share one guard. Reconnection only retries a failure.
export function resumeChecks(check: () => void, now = Date.now) {
  let lastRetry: number | undefined
  let pending = false
  return (state: { releaseFailed: boolean; releaseRetryAt?: number; checkingRelease: boolean;
    updateProgress: number | null }, enabled: boolean, trigger: 'resume' | 'settled' | 'periodic' = 'resume') => {
    // The failed request may finish after the browser has already signalled online.
    if (trigger === 'settled' && !pending) return
    const periodic = trigger === 'periodic'
    if (!periodic) pending = enabled && state.checkingRelease && state.updateProgress === null
    const time = now()
    if (!enabled || (!periodic && !state.releaseFailed) || state.checkingRelease || state.updateProgress !== null ||
        (state.releaseRetryAt ?? 0) > time || (lastRetry !== undefined && time >= lastRetry && time - lastRetry < 30_000)) return
    if (!periodic) lastRetry = time
    check()
  }
}
