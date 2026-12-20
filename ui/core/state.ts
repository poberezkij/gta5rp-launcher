import type { Page } from '../../src/app/frame.ts'
import type { PaneId } from '../../src/features/settings/model.ts'
import type { Server } from '../../src/features/servers/model.ts'
import type { Article } from '../../src/features/news/model.ts'
import type { Patch, ReleaseEntry } from '../../src/features/updates/archive.ts'
import type { GameInstallation, GameStatusState } from '../domain/gameStatus.ts'
import type { Transfer } from '../domain/transfer.ts'

export interface Hardware {
  games?: GameInstallation[]
  ragePath?: string | null
  volumes?: unknown
  usage?: number | null
  available?: number
  usable?: number
}

export interface LauncherState extends GameStatusState, Transfer {
  page: Page
  settingsQuery: string
  settingsPane: PaneId
  serverFilter: string
  favoritesOnly: boolean
  slotsOnly: boolean
  inTray: boolean
  cacheBytes: number | null
  games: GameInstallation[]
  scanned: boolean
  desktop: { startup?: boolean }
  hardware: Hardware
  rage: boolean
  rageRepair: boolean
  servers: Server[]
  favorites: Set<string>
  timings: Record<string, number | null>
  measuredAt: Record<string, number>
  offline: boolean
  serverIssue: string
  newsIssue: string
  blogIssue: string
  savedAt: number
  lastRefresh: number
  news: Article[]
  projectNews: Article[] | null
  cacheNews: string
  cacheBlog: string
  slide: number
  updatesTab: 'game' | 'launcher'
  patches: Patch[] | null
  archiveYear: string
  archivePage: number
  excerpts: Record<string, string[]>
  expanded: Map<string, boolean>
  version: string
  releases: ReleaseEntry[] | null
  availableVersion: string
  unsigned: boolean
  integrity: string
  afterGame: string
  heldVersion: string
  updateSize: number | null
  checkingRelease: boolean
  releaseFailed: boolean
  releaseRetryAt: number
  releaseSource: string
  manualUpdateCheck: boolean
  duplicate: boolean
  previewUpdate: boolean
}

// Shared data only. Keep transient timers and DOM references in their owners.
export const state: LauncherState = {
  // Navigation and preferences
  page: 'home',
  settingsQuery: '',
  settingsPane: 'game',
  serverFilter: '',
  favoritesOnly: false,
  slotsOnly: false,
  inTray: false,
  cacheBytes: null,

  // Game library, machine and connection
  games: [],
  scanned: false,
  desktop: {},
  hardware: {},
  rage: false,
  rageRepair: false,
  pendingServer: '',
  launchChecking: false,
  launchElapsed: 0,
  launchProgress: null,
  gameStarting: false,
  waitId: '',
  cancelledWait: '',
  rageRunning: false,
  rageInstalling: false,
  rageSetupStage: '',
  runningEdition: '',
  retry: false,
  lastLaunchTarget: null,
  reconnect: null,

  // Servers and feeds
  servers: [],
  favorites: new Set(),
  timings: {},
  measuredAt: {},
  offline: false,
  serverIssue: '',
  newsIssue: '',
  blogIssue: '',
  savedAt: 0,
  lastRefresh: 0,
  news: [],
  projectNews: null,
  cacheNews: '',
  cacheBlog: '',
  slide: 0,

  // Changelog
  updatesTab: 'game',
  patches: null,
  archiveYear: '',
  archivePage: 0,
  excerpts: {},
  expanded: new Map(),

  // Signed launcher updates
  version: '',
  releases: null,
  availableVersion: '',
  unsigned: false,
  updateProgress: null,
  updatePhase: '',
  updateSpeed: 0,
  updateEta: 0,
  updateBytes: 0,
  downloadSize: 0,
  downloadSource: '',
  integrity: '',
  afterGame: '',
  heldVersion: '',
  downloadId: '',
  cancelling: false,
  updateSize: null,
  checkingRelease: false,
  releaseFailed: false,
  releaseRetryAt: 0,
  releaseSource: '',
  manualUpdateCheck: false,

  // Preview assertions
  duplicate: false,
  previewUpdate: false,
}
