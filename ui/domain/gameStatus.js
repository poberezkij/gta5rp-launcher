// The native poller can report the previous wait after cancellation, or
// report idle while the launch command is still checking the installation.
export function applyGameStatus(s, d) {
  if (s.launchChecking && !d.game && !d.pending && !d.timedOut) return null
  if (d.waitId && d.waitId === s.cancelledWait) return null

  const changed = s.runningEdition !== d.game || s.pendingServer !== (d.pending || '')
  const progress = d.pending ? d.launch || s.launchProgress : null
  const stageChanged = s.launchChecking || s.gameStarting !== !!d.gameStarting ||
    JSON.stringify(s.launchProgress) !== JSON.stringify(progress) ||
    s.rageInstalling !== !!d.rageInstalling || s.rageRunning !== !!d.rageRunning ||
    s.gamePid !== (d.pid || 0) || s.launchElapsed !== (d.elapsed || 0)
  const rescan = (s.rageInstalling && !d.rageInstalling) || (!s.rage && !s.rageRunning && !!d.rageRunning)
  const started = !!d.game && !s.runningEdition
  const ended = !d.game && !!s.runningEdition
  if (d.cancelled) s.cancelledWait = d.cancelled
  if (d.cancelled || d.timedOut) s.retry = true
  if (d.game) {
    s.retry = false
    if (s.gamePid !== d.pid) s.requestedExit = false
  }
  if (started && s.pendingServer) s.lastLaunchTarget = s.pendingServer
  if (ended) {
    s.reconnect = s.requestedExit ? null : s.lastLaunchTarget
    s.lastLaunchTarget = null
    s.requestedExit = false
  }
  if (d.game || d.pending) s.reconnect = null
  s.rageInstalling = !!d.rageInstalling
  s.launchProgress = progress
  s.gameStarting = !!d.gameStarting
  s.rageSetupStage = ''
  s.launchChecking = false
  s.rageRunning = !!d.rageRunning
  s.gamePid = d.pid || 0
  s.launchElapsed = d.elapsed || 0
  s.waitId = d.waitId || ''
  s.pendingServer = d.pending || ''
  s.runningEdition = d.game
  return { changed, stageChanged, rescan, started, reconnect: ended && !!s.reconnect }
}
