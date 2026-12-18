// Shared data only. Keep transient timers and DOM references in their owners.
export const state = {
  // Navigation and preferences
  page: 'home',
  choosing: false,
  settingsQuery: '',
  serverFilter: '',
  favoritesOnly: false,
  slotsOnly: false,
  inTray: false,

  // Game library, machine and connection
  games: [],
  desktop: {},
  hardware: {},
  official: false,
  rage: false,
  pendingServer: '',
  pendingId: '',
  launchChecking: false,
  launchElapsed: 0,
  waitId: '',
  cancelledWait: '',
  updatePhase: '',
  rageRunning: false,
  gamePid: 0,
  runningEdition: '',
  retry: false,

  // Servers and feeds
  servers: [],
  favorites: new Set(),
  timings: {},
  measuredAt: {},
  offline: false,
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
  afterGame: '',
  downloadId: '',
  cancelling: false,
  updateSize: null,
  checkingRelease: false,
  releaseFailed: false,
  manualUpdateCheck: false,
}
