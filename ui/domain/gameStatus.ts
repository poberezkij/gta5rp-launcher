export type Edition = 'Legacy' | 'Enhanced'
export interface GameInstallation {
  edition: Edition
  platform?: string
  active?: boolean
  dir?: string
}

export interface LaunchProgress {
  edition: Edition
  platform?: string
  already?: string[]
  seen?: string[]
  released?: boolean
}

export interface GameStatusState {
  launchChecking: boolean
  pendingServer: string
  launchElapsed: number
  launchProgress: LaunchProgress | null
  waitId: string
  cancelledWait: string
  gameStarting: boolean
  runningEdition: Edition | ''
  rage: boolean
  rageRunning: boolean
  rageInstalling: boolean
  rageSetupStage: 'download' | 'confirm' | ''
  lastLaunchTarget: string | null
  reconnect: string | null
  retry: boolean
}

export interface GameStatusEvent {
  game: Edition | ''
  pending?: string | null
  launch?: LaunchProgress | null
  waitId?: string | null
  cancelled?: string
  elapsed?: number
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

function observations(value: unknown): value is string[] | undefined {
  return value === undefined || (Array.isArray(value) && value.every(item => typeof item === 'string'))
}

// The initial snapshot and a poll have different sets of optional fields.
// Reject a malformed one as a unit, before changing the current attempt.
export function isGameStatusEvent(value: unknown): value is GameStatusEvent {
  if (!record(value) || (value.game !== '' && !isEdition(value.game))) return false
  for (const key of ['gameStarting', 'timedOut', 'rageInstalling', 'rageRunning']) {
    if (value[key] !== undefined && typeof value[key] !== 'boolean') return false
  }
  if (value.pending != null && typeof value.pending !== 'string') return false
  if (value.waitId != null && typeof value.waitId !== 'string') return false
  if (value.cancelled !== undefined && typeof value.cancelled !== 'string') return false
  if (value.elapsed !== undefined && (typeof value.elapsed !== 'number' ||
    !Number.isSafeInteger(value.elapsed) || value.elapsed < 0)) return false
  if (value.game && (value.pending || value.cancelled || value.timedOut || value.gameStarting)) return false
  if (value.pending && (value.timedOut || value.cancelled)) return false
  const p = value.launch
  return p == null || (record(p) && isEdition(p.edition) &&
    (p.platform === undefined || typeof p.platform === 'string') &&
    (p.released === undefined || typeof p.released === 'boolean') &&
    observations(p.already) && observations(p.seen))
}

function sameList(a: string[] = [], b: string[] = []) {
  return a.length === b.length && a.every((value, i) => value === b[i])
}

function sameProgress(a: LaunchProgress | null, b: LaunchProgress | null) {
  return a === b || (!!a && !!b && a.edition === b.edition && a.platform === b.platform &&
    !!a.released === !!b.released && sameList(a.seen, b.seen) && sameList(a.already, b.already))
}

export function applyGameStatus(s: GameStatusState, d: unknown) {
  if (!isGameStatusEvent(d)) return null
  // Polling and command responses may be delivered in either order. Never let
  // an old response reactivate an ended wait or cancel its replacement.
  if (s.launchChecking && !d.game && !d.pending) return null
  if (s.runningEdition && (d.pending || d.cancelled || d.timedOut)) return null
  if (d.cancelled && s.waitId && d.cancelled !== s.waitId) return null
  if (d.pending && d.waitId && d.waitId === s.cancelledWait) return null

  const pending = d.pending || ''
  const continuing = pending && pending === s.pendingServer && (!d.waitId || !s.waitId || d.waitId === s.waitId)
  const waitId = pending ? d.waitId || (continuing ? s.waitId : '') : ''
  const elapsed = pending ? d.elapsed ?? (continuing ? s.launchElapsed : 0) : 0
  if (continuing) {
    if (d.elapsed !== undefined && d.elapsed < s.launchElapsed) return null
    if (d.launch && s.launchProgress?.released && !d.launch.released) return null
    if (d.launch && s.launchProgress?.seen?.some(key => !d.launch?.seen?.includes(key))) return null
  }

  const changed = s.runningEdition !== d.game || s.pendingServer !== pending
  const progress = pending ? d.launch ?? (continuing ? s.launchProgress : null) : null
  const retry = !d.game && !!(d.cancelled || d.timedOut || s.retry)
  const stageChanged = s.launchChecking || s.retry !== retry || s.waitId !== waitId || s.gameStarting !== !!d.gameStarting ||
    !sameProgress(s.launchProgress, progress) ||
    s.rageInstalling !== !!d.rageInstalling || s.rageRunning !== !!d.rageRunning ||
    s.launchElapsed !== elapsed
  const rescan = (s.rageInstalling && !d.rageInstalling) || (!s.rage && !s.rageRunning && !!d.rageRunning)
  const started = !!d.game && !s.runningEdition
  const ended = !d.game && !!s.runningEdition
  if (d.cancelled) s.cancelledWait = d.cancelled
  else if (s.waitId && !pending) s.cancelledWait = s.waitId
  s.retry = retry
  if (started && s.pendingServer) s.lastLaunchTarget = s.pendingServer
  if (ended) {
    s.reconnect = s.lastLaunchTarget
    s.lastLaunchTarget = null
  }
  if (d.game || pending) s.reconnect = null
  s.rageInstalling = !!d.rageInstalling
  s.launchProgress = progress
  s.gameStarting = !!d.gameStarting
  s.rageSetupStage = ''
  s.launchChecking = false
  s.rageRunning = !!d.rageRunning
  s.launchElapsed = elapsed
  s.waitId = waitId
  s.pendingServer = pending
  s.runningEdition = d.game
  return { changed, stageChanged, rescan, started, reconnect: ended && !!s.reconnect }
}

// The native dispatch completes after it emits a status or error. Its timing
// includes download and UAC. Only guard delivery after dispatch has settled.
export async function watchLaunchResult(
  s: GameStatusState, attempt: LaunchProgress, dispatch: Promise<void>, onLost: () => void,
) {
  const waiting = () => s.launchChecking && s.launchProgress === attempt && !s.waitId && !s.runningEdition
  const recover = () => {
    if (!waiting()) return
    s.launchChecking = false
    s.launchProgress = null
    s.rageSetupStage = ''
    s.pendingServer = ''
    s.retry = true
    onLost()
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
