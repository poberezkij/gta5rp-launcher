export type Edition = 'Legacy' | 'Enhanced'
export interface GameInstallation {
  edition: Edition
  platform?: string
  active?: boolean
  dir?: string
}

export interface GameStatusState {
  hasGameStatus?: boolean
  launchChecking: boolean
  pendingServer: string
  launchAttempt: number
  waitId: string
  cancelledWait: string
  gameStarting: boolean
  runningEdition: Edition | ''
  rage: boolean
  rageRunning: boolean
  rageInstalling: boolean
  rageSetupStage: 'download' | 'confirm' | ''
  issue: Readonly<{ message: string; source: 'launch' | 'timeout' }> | null
}

export interface GameStatusEvent {
  initialGame?: boolean
  gameStatusUnavailable?: boolean
  game: Edition | ''
  pending?: string | null
  waitId?: string | null
  cancelled?: string
  timedOut?: boolean
  gameStarting?: boolean
  rageInstalling?: boolean
  rageRunning?: boolean
}

export function isEdition(value: unknown): value is Edition {
  return value === 'Legacy' || value === 'Enhanced'
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// The initial snapshot and a poll have different sets of optional fields.
// Reject a malformed one as a unit, before changing the current attempt.
export function isGameStatusEvent(value: unknown): value is GameStatusEvent {
  if (!record(value) || (value.game !== '' && !isEdition(value.game))) return false
  for (const key of ['initialGame', 'gameStarting', 'timedOut', 'rageInstalling', 'rageRunning']) {
    if (value[key] !== undefined && typeof value[key] !== 'boolean') return false
  }
  if (value.pending != null && typeof value.pending !== 'string') return false
  if (value.waitId != null && typeof value.waitId !== 'string') return false
  if (value.cancelled !== undefined && typeof value.cancelled !== 'string') return false
  if (value.game && (value.pending || value.cancelled || value.timedOut || value.gameStarting)) return false
  if (value.pending && (value.timedOut || value.cancelled)) return false
  return true
}

export function applyGameStatus(s: GameStatusState, d: unknown) {
  if (!isGameStatusEvent(d)) return null
  // Older startup envelopes include metadata and process state together.
  if ((d.initialGame || 'version' in d) && s.hasGameStatus) return null
  // Polling and command responses may be delivered in either order. Never let
  // an old response reactivate an ended wait or cancel its replacement.
  if (s.launchChecking && !d.game && !d.pending) return null
  if (s.runningEdition && (d.pending || d.cancelled || d.timedOut)) return null
  if (d.cancelled && s.waitId && d.cancelled !== s.waitId) return null
  if (d.pending && d.waitId && d.waitId === s.cancelledWait) return null
  s.hasGameStatus = true

  const pending = d.pending || ''
  const continuing = pending && pending === s.pendingServer && (!d.waitId || !s.waitId || d.waitId === s.waitId)
  const waitId = pending ? d.waitId || (continuing ? s.waitId : '') : ''
  const changed = s.runningEdition !== d.game || s.pendingServer !== pending
  const controlsChanged = s.launchChecking || !!d.timedOut || s.waitId !== waitId || s.gameStarting !== !!d.gameStarting ||
    s.rageInstalling !== !!d.rageInstalling || s.rageRunning !== !!d.rageRunning
  const rescan = (s.rageInstalling && !d.rageInstalling) || (!s.rage && !s.rageRunning && !!d.rageRunning)
  const started = !!d.game && !s.runningEdition
  if (d.cancelled) s.cancelledWait = d.cancelled
  else if (s.waitId && !pending) s.cancelledWait = s.waitId
  if (d.game || pending || d.gameStarting) s.issue = null
  if (d.timedOut) s.issue = {
    source: 'timeout',
    message: 'Уже 90 секунд нет активного клиента RAGE MP. Проверьте вход в игровой магазин и пути к игре.',
  }
  s.rageInstalling = !!d.rageInstalling
  s.gameStarting = !!d.gameStarting
  s.rageSetupStage = ''
  s.launchChecking = false
  s.rageRunning = !!d.rageRunning
  s.waitId = waitId
  s.pendingServer = pending
  s.runningEdition = d.game
  return { changed, controlsChanged, rescan, started }
}

export function markLaunchFailed(s: GameStatusState, message: string | null) {
  s.launchChecking = false
  s.rageSetupStage = ''
  s.pendingServer = ''
  s.issue = message ? { message, source: 'launch' } : null
}

// The native dispatch completes after it emits a status or error. Its timing
// includes download and UAC. Only guard delivery after dispatch has settled.
export async function watchLaunchResult(
  s: GameStatusState, dispatch: Promise<void>, onLost: (message: string) => void,
) {
  const attempt = ++s.launchAttempt
  const waiting = () => s.launchChecking && s.launchAttempt === attempt && !s.waitId && !s.runningEdition
  const recover = () => {
    if (!waiting()) return
    const message = 'Не удалось получить состояние игры. Проверьте RAGE MP перед повторной попыткой.'
    markLaunchFailed(s, message)
    onLost(message)
  }
  try {
    await dispatch
  } catch {
    recover()
    return
  }
  if (waiting()) {
    const timer = setTimeout(recover, 10_000)
    timer.unref?.()
  }
}
