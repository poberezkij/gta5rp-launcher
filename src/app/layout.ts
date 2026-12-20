import { runtime } from '../core/runtime.ts'
import { serverReading } from '../domain/serverFreshness.ts'
import { refreshContent } from './contentRefresh.ts'
import { updateSidebar } from '../features/home/summary'
import { $, content } from '../core/dom.ts'
import { state } from '../core/state.ts'
import { checkUpdates } from '../features/updates/releases.ts'
import { noticeCount } from '../features/notifications/controller.ts'
import { current } from '../core/select.ts'
import { preference } from '../core/storage.ts'
import { showServers } from '../features/servers/controller.ts'
import { launchStatus } from '../features/launch/controller.ts'
import { showUpdates } from '../features/updates/controller.ts'
import { stopCoverTimer, feedKey, rememberStrip, homepage, showNews, sameReader } from '../features/news/controller.ts'
import { showSettings } from '../features/settings/controller.ts'
import { hideProfile, showProfile } from '../features/profile/controller.ts'

import { slideMarker, type Frame, type Page } from './frame'

const positions = new Map<Page, number>()
let mounted: Page | undefined

export function navigate(value: Page) {
  if (value === 'settings') {
    state.settingsPane = 'game'
    state.settingsQuery = ''
    if (state.page === value) content.scrollTop = 0
  }
  if (state.page === value) {
    // Programmatic links may change the article or tab inside the same section.
    if (value !== 'home') render()
    return
  }
  positions.set(state.page, content.scrollTop)
  const previous = $(state.page)!.getBoundingClientRect()
  state.settingsQuery = ''
  state.page = value
  refreshContent()
  if (value === 'updates' && (!state.releases || state.releaseFailed)) checkUpdates()
  state.serverFilter = ''
  state.favoritesOnly = false
  state.slotsOnly = false
  render(false, true)
  content.scrollTop = value === 'settings' ? 0 : positions.get(value) || 0
  slideMarker(value, previous.top)
}

function updateChrome(navigating: boolean) {
  if (!navigating) noticeCount()
  const s = current()
  const { fresh, previous, total, compact, status, checked, issue } = serverReading(state)
  const saved = state.servers.length > 0
  const oldCount = $('status')!.textContent
  runtime.frame({
    page: state.page, server: s,
    serverName: s?.name || (preference('server') && saved ? 'Недоступен' : '—'),
    hasData: fresh, total, status, title: previous && issue ? issue + ' · ' + checked : checked,
    checkedAt: !saved && state.offline ? 'Нет данных' : compact,
    lastSuccess: checked, offline: state.offline || previous,
  } satisfies Frame)
  launchStatus()
  if (oldCount !== status && !document.body.classList.contains('still'))
    $('status')!.animate([{ opacity: 0.3 }, { opacity: 1 }], 220)
  if (state.page === 'home' && !state.inTray) updateSidebar(s)
}

const pages = { home: homepage, profile: showProfile, settings: showSettings,
  updates: showUpdates, servers: showServers, news: showNews } satisfies Record<Page, () => void>

export function render(chromeOnly = false, navigating = false) {
  updateChrome(navigating)
  if (chromeOnly === true) return
  const next = state.page
  const same = mounted === next
  if (same) {
    if (next === 'home' && content.querySelector<HTMLElement>('.headline')?.dataset.feed === feedKey()) return
    if (next === 'news' && sameReader()) return
    if (next === 'settings') {
      const scroll = content.scrollTop
      showSettings()
      content.scrollTop = scroll
      return
    }
    if (next === 'servers' || next === 'profile') return pages[next]()
  }

  const restore = same && next === 'updates' && document.activeElement?.id === 'checkRelease'
      ? () => document.getElementById('checkRelease')?.focus({ preventScroll: true })
      : undefined
  const scroll = same && next !== 'home' ? content.scrollTop : 0
  if (mounted === 'home') {
    rememberStrip()
    stopCoverTimer()
  }
  if (mounted === 'profile') hideProfile()
  else if (mounted) runtime.clearPage(mounted)
  mounted = next
  pages[next]()
  if (same && next !== 'home') content.scrollTop = scroll
  restore?.()
}
