import {
  applyGameStatus, markLaunchFailed, watchLaunchResult, type GameInstallation, type GameStatusState,
} from '../../domain/gameStatus.ts'

interface Session extends GameStatusState {
  games: readonly GameInstallation[]
  scanned: boolean
  rageRepair: boolean
}

const session: Session = {
  games: [],
  scanned: false,
  rage: false,
  rageRepair: false,
  pendingServer: '',
  launchChecking: false,
  launchAttempt: 0,
  gameStarting: false,
  waitId: '',
  cancelledWait: '',
  rageRunning: false,
  rageInstalling: false,
  rageSetupStage: '',
  runningEdition: '',
  issue: null,
}

export const launch: Readonly<Session> = session

export function setGames(games: readonly GameInstallation[]) {
  session.games = games
  session.scanned = true
}

export function setRageStatus(available: boolean, repair = false) {
  if (available !== session.rage || repair !== session.rageRepair) clearLaunchIssue()
  session.rage = available
  session.rageRepair = repair
}

export function beginLaunch(server: string, send: () => Promise<void>, onLost: (message: string) => void) {
  session.waitId = ''
  clearLaunchIssue()
  session.launchChecking = true
  session.pendingServer = server
  return watchLaunchResult(session, send(), onLost)
}

export function setSetupStage(stage: string) {
  if (!session.launchChecking || (stage !== 'download' && stage !== 'confirm')) return false
  session.rageSetupStage = stage
  return true
}

export function receiveStatus(event: unknown) {
  return applyGameStatus(session, event)
}

export function failLaunch(message: string | null) {
  if (session.launchChecking) markLaunchFailed(session, message)
}

export function clearLaunchIssue() {
  session.issue = null
}
