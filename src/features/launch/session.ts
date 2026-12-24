import {
  applyGameStatus, markLaunchFailed, watchLaunchResult, type Edition, type GameInstallation, type GameStatusState,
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

let attempted: { id: string; edition: Edition } | undefined

// A scan or an updated server list can change the default without a user click.
export function launchFor(serverId?: string, edition?: string): Readonly<Session> {
  if (session.issue && attempted && (attempted.id !== serverId || attempted.edition !== edition))
    return { ...session, issue: null }
  return launch
}

export function beginLaunch(
  server: { id: string; name: string }, edition: Edition,
  send: () => Promise<void>, onLost: (message: string) => void,
) {
  session.waitId = ''
  clearLaunchIssue()
  session.launchChecking = true
  attempted = { id: server.id, edition }
  session.pendingServer = server.name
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
