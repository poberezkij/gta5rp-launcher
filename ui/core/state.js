// Shared data only. Keep transient timers and DOM references in their owners.
export const state = {
  // Navigation and preferences
  /** @type {import('../../src/app/frame').Page} */
  page: 'home',
  settingsQuery: '',
  settingsPane: 'game',
  serverFilter: '',
  favoritesOnly: false,
  slotsOnly: false,
  inTray: false,
  cacheBytes: null,

  // Game library, machine and connection
  /** @type {import('../domain/gameStatus').GameInstallation[]} */
  games: [],
  scanned: false,
  desktop: {},
  hardware: {},
  rage: false,
  rageRepair: false,
  pendingServer: '',
  launchChecking: false,
  launchElapsed: 0,
  /** @type {import('../domain/gameStatus').LaunchProgress | null} */
  launchProgress: null,
  gameStarting: false,
  waitId: '',
  cancelledWait: '',
  rageRunning: false,
  rageInstalling: false,
  /** @type {import('../domain/gameStatus').GameStatusState['rageSetupStage']} */
  rageSetupStage: '',
  /** @type {import('../domain/gameStatus').GameStatusState['runningEdition']} */
  runningEdition: '',
  retry: false,
  /** @type {string | null} */
  lastLaunchTarget: null,
  /** @type {string | null} */
  reconnect: null,

  // Servers and feeds
  /** @type {import('../../src/features/servers/model').Server[]} */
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
