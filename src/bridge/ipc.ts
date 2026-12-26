import type { Article } from '../features/news/model.ts'
import type { Server } from '../features/servers/model.ts'
import type { Patch, ReleaseEntry } from '../features/updates/archive.ts'
import { isEdition, isGameStatusEvent, type GameInstallation, type GameStatusEvent } from '../domain/gameStatus.ts'

export interface Hardware {
  games?: readonly GameInstallation[]
  ragePath?: string | null
  volumes?: unknown
  usage?: number | null
  available?: number
  usable?: number
}

export interface LaunchRequest {
  serverId: string
  edition: import('../domain/gameStatus.ts').Edition
  installIfMissing: boolean
}

export type Values = Record<string, string>
export type Snapshot = { schema: 1; revision: number; values: Values; recovered?: true }
export type Sample = { time: number; players: number }

const stores = ['Steam', 'Epic', 'Rockstar'] as const
const checks = ['ready', 'missing', 'incomplete', 'unknown'] as const
type Store = typeof stores[number]
export type ComponentCheck = typeof checks[number]
export interface GameDiagnostics {
  games: { edition: GameInstallation['edition']; store: Store | 'Unknown'; status: ComponentCheck }[]
  stores: { name: Store; status: ComponentCheck }[]
  rage: ComponentCheck
  updater: ComponentCheck
}

function componentStatus(value: unknown): value is ComponentCheck {
  return checks.some(status => status === value)
}

function diagnosticReport(value: unknown): value is GameDiagnostics {
  if (!record(value) || !componentStatus(value.rage) || !componentStatus(value.updater)) return false
  const { games, stores: clients } = value
  return Array.isArray(games) && games.length === 2 && games.every(game =>
    record(game) && isEdition(game.edition) && componentStatus(game.status) &&
    (game.store === 'Unknown' || stores.some(store => store === game.store))) &&
    games[0].edition !== games[1].edition &&
    Array.isArray(clients) && clients.length === stores.length &&
    stores.every(name => clients.some(client =>
      record(client) && client.name === name && componentStatus(client.status)))
}

// A single startup message can update multiple domains. Optional fields are
// absent until the corresponding command completes. Null clears an old value.
type SavedServer = Pick<Server, 'id' | 'name' | 'players' | 'max'>
export type OrbitEvent = Partial<GameStatusEvent> & {
  version?: string
  alreadyRunning?: boolean
  shellReady?: boolean
  inTray?: boolean
  desktop?: { startup?: boolean }
  uiStall?: string
  seconds?: number
  rage?: boolean
  rageRepair?: boolean
  rageSetupStage?: string
  games?: GameInstallation[]
  paths?: { ragePath?: string | null }
  stores?: { steam: boolean; egs: boolean; rgl: boolean } | null
  checkedPaths?: boolean
  gameDiagnostics?: GameDiagnostics
  pathRequest?: string
  cacheBytes?: number | null
  cacheSize?: number | null
  system?: Hardware
  diagnosticSaved?: boolean
  started?: string
  list?: Server[]
  snapshot?: { rows: SavedServer[]; time: number } | null
  offline?: boolean
  ping?: string
  ms?: number | null
  portalIssue?: string
  unavailable?: string
  cached?: string
  project?: Article[]
  news?: Article[]
  patches?: Patch[]
  articleId?: string
  articleRequest?: string
  lines?: string[]
  savedStory?: boolean
  video?: string | null
  moreVideos?: string[]
  truncated?: boolean
  releaseNotes?: string
  history?: ReleaseEntry[]
  releaseSource?: string
  releaseCheckDue?: boolean
  releaseError?: boolean
  available?: string | null
  updateSize?: number | null
  unsigned?: boolean
  retryAt?: number | null
  previousPatch?: string
  previousError?: string
  localBackup?: boolean
  installDeferred?: string
  installError?: string
  integrity?: null
  packageReady?: boolean
  downloadCancelled?: boolean
  progress?: number
  phase?: string
  source?: string
  total?: number
  bytes?: number
  speed?: number
  eta?: number
  downloadId?: string
  exitRequested?: boolean
  command?: string
  error?: string
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function savedServer(row: unknown) {
  return record(row) && typeof row.name === 'string' && typeof row.id === 'string' &&
    count(row.players) && count(row.max)
}

function isEvent(value: unknown): value is OrbitEvent {
  if (!record(value)) return false
  for (const key of ['version', 'error', 'command', 'phase', 'downloadId', 'articleId', 'articleRequest',
    'ping', 'uiStall', 'started', 'rageSetupStage', 'portalIssue', 'unavailable', 'cached', 'source',
    'releaseNotes', 'releaseSource', 'previousPatch', 'previousError', 'installDeferred', 'installError']) {
    if (key in value && typeof value[key] !== 'string') return false
  }
  for (const key of ['rage', 'inTray', 'gameStarting', 'alreadyRunning', 'shellReady', 'rageRepair',
    'checkedPaths', 'diagnosticSaved', 'offline', 'savedStory', 'truncated', 'releaseCheckDue', 'releaseError', 'unsigned', 'localBackup',
    'packageReady', 'downloadCancelled', 'rageInstalling', 'rageRunning', 'exitRequested', 'initialGame', 'gameStatusUnavailable']) {
    if (key in value && typeof value[key] !== 'boolean') return false
  }
  for (const key of ['bytes', 'total', 'seconds', 'speed', 'eta']) {
    if (key in value && !count(value[key])) return false
  }
  for (const key of ['ms', 'cacheBytes', 'cacheSize', 'updateSize', 'retryAt']) {
    if (value[key] != null && !count(value[key])) return false
  }
  if ('game' in value && !isGameStatusEvent(value)) return false
  if ('games' in value && !(Array.isArray(value.games) && value.games.every(game => record(game) &&
    isEdition(game.edition) && (!('active' in game) || typeof game.active === 'boolean') &&
    (!('dir' in game) || typeof game.dir === 'string') &&
    (!('platform' in game) || typeof game.platform === 'string')))) return false
  if ('desktop' in value && !(record(value.desktop) && typeof value.desktop.startup === 'boolean')) return false
  if ('paths' in value && !(record(value.paths) &&
    (value.paths.ragePath == null || typeof value.paths.ragePath === 'string'))) return false
  const stores = value.stores
  if (stores != null && !(record(stores) &&
    ['steam', 'egs', 'rgl'].every(key => typeof stores[key] === 'boolean'))) return false
  if ('pathRequest' in value && (typeof value.pathRequest !== 'string' || !/^\d{1,10}$/.test(value.pathRequest))) return false
  if ('gameDiagnostics' in value &&
    (value.checkedPaths !== true || !Array.isArray(value.games) || !diagnosticReport(value.gameDiagnostics))) return false
  if ('system' in value && !record(value.system)) return false
  if ('list' in value && !(Array.isArray(value.list) && value.list.every(row =>
    record(row) && savedServer(row) && typeof row.online === 'boolean' &&
    (row.icon == null || typeof row.icon === 'string')))) return false
  const snapshot = value.snapshot
  if (snapshot != null && !(record(snapshot) && count(snapshot.time) &&
    Array.isArray(snapshot.rows) && snapshot.rows.every(savedServer))) return false
  if (value.available != null && typeof value.available !== 'string') return false
  if ('integrity' in value && value.integrity !== null) return false
  if ('progress' in value && (!count(value.progress) || value.progress > 100)) return false
  if ('history' in value && !(Array.isArray(value.history) && value.history.every(row =>
    record(row) && typeof row.tag === 'string' && typeof row.date === 'string' &&
    typeof row.body === 'string'))) return false
  if (('articleId' in value || 'lines' in value) && !strings(value.lines)) return false
  if (value.video != null && (typeof value.video !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(value.video))) return false
  if ('moreVideos' in value && (!value.video || !strings(value.moreVideos) ||
    value.moreVideos.length >= 32 || !value.moreVideos.every(id => /^[A-Za-z0-9_-]{11}$/.test(id)))) return false
  for (const key of ['project', 'news', 'patches']) {
    const rows = value[key]
    if (key in value && !(Array.isArray(rows) && rows.every(row => record(row) &&
      typeof row.id === 'string' && typeof row.title === 'string' && typeof row.date === 'string' &&
      (key === 'patches' ? strings(row.lines) && (!('count' in row) || count(row.count)) &&
        (!('bodyRevision' in row) || (typeof row.bodyRevision === 'string' && /^[a-f0-9]{64}$/.test(row.bodyRevision))) :
        ['image', 'large', 'video'].every(field => row[field] == null || typeof row[field] === 'string'))))) return false
  }
  return true
}

type Commands = {
  diagnostic_report: [{ measure: boolean }, { id: string; text: string }]
  diagnostic_save: [{ id: string }, boolean]
  diagnostic_close: [{ id: string }, void]
  settings_recovery: [undefined, ConfigHealth & { token: string | null }]
  settings_restore: [{ token: string }, void]
  launch_game: [{ request: LaunchRequest }, void]
  idle_window: [{ idle: boolean }, void]
  blog_lines: [{ id: string; revision: string }, string[]]
  settings_read: [undefined, Snapshot | null]
  settings_save: [{ expectedRevision: number; values: Values }, number]
  agreement: [{ action: 'accept' | 'shown' | 'status' | 'startupError' }, boolean]
  legacy: [undefined, boolean]
  population: [{ server: `server${number}`; range: '24h' | '7d' | '30d' }, Sample[]]
  // Screens dispatch dynamic link IDs and compound commands.
  dispatch: [{ message: string }, void]
  report: [{ data: Record<string, unknown> }, void]
  capture: [{ name: string }, void]
}
type Native = {
  core: { invoke: (name: string, args?: object) => Promise<unknown> }
  event: { listen: (name: string, cb: (event: { payload: unknown }) => void) => Promise<() => void> }
}
declare global {
  interface Window { __TAURI__: Native }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const states = ['valid', 'missing', 'invalid', 'future', 'unreadable'] as const
type ConfigState = typeof states[number]
type ConfigHealth = { schema: 1; primary: ConfigState; backup: ConfigState }
function health(value: unknown): value is ConfigHealth {
  return record(value) && value.schema === 1 && states.some(v => value.primary === v) && states.some(v => value.backup === v)
}
const ticket = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v)
const milestones = ['coreReadyMs', 'windowStartMs', 'windowReadyMs', 'frontendReadyMs'] as const
const components = ['legacy', 'enhanced', 'rage', 'updater', 'steam', 'epic', 'rockstar'] as const
const updateCodes = ['updateChecked', 'updateError', 'installError', 'downloading', 'verifying', 'installing',
  'restarting', 'downloadCancelled', 'deferred', 'verified']
const operationCodes = [...updateCodes, 'ready', 'offline', 'servers', 'news', 'newsError', 'checkingGame',
  'gameStatusUnavailable', 'rageDownload', 'rageConfirm', 'launchRequested', 'launchFailed', 'launchCancelled',
  'launchAccessDenied', 'launchFileMissing', 'launchFileBusy',
  'launchTimeout', 'gameRunning', 'previousChecked', 'previousError', 'integrityChecked', 'downloadRetry', 'stalled', 'checked']
type ResourceSample =
  | { status: 'notRequested' | 'unavailable' }
  | { status: 'measured'; processes: number; privateMiB: number; cpuPercent: number; intervalMs: number }
export type Diagnostic = {
  schema: 1; version: string; safeMode: boolean; settings: ConfigHealth
  clients: Record<typeof components[number], ComponentCheck>
  network: { portal: boolean | null; ageSeconds: number | null; servers: number | null; lastPingMs: string | null }
  update: string | null
  operations?: { at: number; event: string }[]
  performance: {
    shellReadyMs: number | null; checkMs: number
    startup?: Record<typeof milestones[number], number | null>
    resources?: ResourceSample
  }
}

function fields(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return record(value) && Object.keys(value).every(key => keys.includes(key))
}

function nullable(value: unknown) {
  return value === null || count(value)
}

function validPerformance(data: unknown) {
  if (!fields(data, ['checkMs', 'shellReadyMs', 'startup', 'resources']) ||
    !count(data.checkMs) || !nullable(data.shellReadyMs)) return false
  const { startup, resources } = data
  if (startup !== undefined) {
    if (!fields(startup, milestones)) return false
    let previous = 0
    for (const ms of [...milestones.map(key => startup[key]), data.shellReadyMs]) {
      if (ms === null) continue
      if (!count(ms) || ms < previous) return false
      previous = ms
    }
  }
  if (resources === undefined) return true
  if (!record(resources)) return false
  if (resources.status === 'unavailable' || resources.status === 'notRequested') return fields(resources, ['status'])
  return resources.status === 'measured' && fields(resources, ['status', 'processes', 'privateMiB', 'cpuPercent', 'intervalMs']) &&
    count(resources.processes) && resources.processes >= 2 && count(resources.privateMiB) &&
    count(resources.intervalMs) && resources.intervalMs > 0 &&
    typeof resources.cpuPercent === 'number' && resources.cpuPercent >= 0 && resources.cpuPercent <= 100
}

function validEnvironment(value: unknown) {
  const band = (v: unknown) => v === null || typeof v === 'string' && ['1-4', '5-8', '9-16', '17-32', '33+'].includes(v)
  return fields(value, ['architecture', 'windowsBuild', 'ramGiB', 'logicalProcessors']) &&
    value.architecture === 'x86_64' && nullable(value.windowsBuild) && band(value.ramGiB) && band(value.logicalProcessors)
}

export function parseDiagnostic(text: string): Diagnostic {
  const d: unknown = JSON.parse(text)
  if (!fields(d, ['schema', 'version', 'safeMode', 'settings', 'clients', 'network', 'update', 'performance',
      'environment', 'operations', 'cacheBytes']) || d.schema !== 1 || typeof d.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(d.version)
    || typeof d.safeMode !== 'boolean' || !fields(d.settings, ['schema', 'primary', 'backup']) || !health(d.settings)
    || !fields(d.clients, components) || !validPerformance(d.performance)
    || (d.environment !== undefined && !validEnvironment(d.environment)) || (d.cacheBytes !== undefined && !nullable(d.cacheBytes))
    || (d.operations !== undefined && !(Array.isArray(d.operations) && d.operations.length <= 20 &&
      d.operations.every(op => fields(op, ['at', 'event']) && count(op.at) && typeof op.event === 'string' && operationCodes.includes(op.event))))
    || !fields(d.network, ['portal', 'ageSeconds', 'servers', 'lastPingMs']) || !nullable(d.network.servers) || !nullable(d.network.ageSeconds)
    || !(d.network.portal === null || typeof d.network.portal === 'boolean')
    || !(d.network.lastPingMs === null || typeof d.network.lastPingMs === 'string' &&
      ['0-60', '61-150', '151+', 'timeout'].includes(d.network.lastPingMs))
    || !(d.update === null || typeof d.update === 'string' && updateCodes.includes(d.update))) throw Error('Invalid diagnostics')
  for (const key of components)
    if (!componentStatus(d.clients[key])) throw Error('Invalid client status')
  return d as Diagnostic
}

function validate(name: keyof Commands, value: unknown): boolean {
  switch (name) {
    case 'diagnostic_report':
      return record(value) && ticket(value.id) && typeof value.text === 'string' && value.text.length <= 32768
    case 'diagnostic_save': return typeof value === 'boolean'
    case 'settings_recovery':
      return health(value) && 'token' in value && (value.token === null || ticket(value.token))
    case 'agreement': case 'legacy': return typeof value === 'boolean'
    case 'settings_read':
      return value === null || (record(value) && value.schema === 1 &&
        Number.isSafeInteger(value.revision) && Number(value.revision) > 0 &&
        record(value.values) && Object.values(value.values).every(item => typeof item === 'string') &&
        (value.recovered === undefined || value.recovered === true))
    case 'settings_save': return Number.isSafeInteger(value) && Number(value) > 0
    case 'blog_lines': return strings(value)
    case 'population':
      return Array.isArray(value) && value.every(item => record(item) &&
        Number.isSafeInteger(item.time) && Number.isSafeInteger(item.players) && Number(item.players) >= 0)
    default: return value == null
  }
}

export function desktop(native: Native) {
  async function invoke<K extends keyof Commands>(name: K,
    ...args: Commands[K][0] extends undefined ? [] : [Commands[K][0]]
  ): Promise<Commands[K][1]> {
    const value = await native.core.invoke(name, args[0])
    if (!validate(name, value)) throw Error('Некорректный ответ ядра для ' + name)
    return value as Commands[K][1]
  }
  function listen(receive: (data: OrbitEvent) => void) {
    return native.event.listen('orbit', ({ payload }) => {
      if (isEvent(payload)) receive(payload)
      else if (record(payload) && payload.checkedPaths === true) {
        const id = typeof payload.pathRequest === 'string' && /^\d{1,10}$/.test(payload.pathRequest)
          ? ':' + payload.pathRequest : ''
        receive({ error: 'invalid', command: 'checkPaths' + id })
      } else if (record(payload) && 'history' in payload) receive({ releaseError: true })
    })
  }
  return {
    invoke, listen,
    onPreviewTick: (tick: () => void) => native.event.listen('preview-tick', tick),
    read: () => invoke('settings_read'),
    save: (expectedRevision: number, values: Values) => invoke('settings_save', { expectedRevision, values }),
  }
}
export type Desktop = ReturnType<typeof desktop>
