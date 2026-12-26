import { runtime } from '../core/runtime.ts'
import { serverReading } from '../domain/serverFreshness.ts'
import { refreshContent } from './contentRefresh.ts'
import { updateSidebar } from '../features/home/summary'
import { $, content } from '../core/dom.ts'
import { windowState, selectPage } from '../core/windowState.ts'
import { settingsState, selectPane } from '../features/settings/state.ts'
import { serverState, setFilters } from '../features/servers/state.ts'
import { updates } from '../features/updates/state.ts'
import { checkUpdates } from '../features/updates/releases.ts'
import { noticeCount } from '../features/notifications/controller.ts'
import { current } from '../features/launch/select.ts'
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
    selectPane('game')
    if (windowState.page === value) content.scrollTop = 0
  }
  if (windowState.page === value) {
    // Programmatic links may change the article or tab inside the same section.
    if (value !== 'home') render()
    return
  }
  positions.set(windowState.page, content.scrollTop)
  const previous = $(windowState.page)!.getBoundingClientRect()
  if (settingsState.settingsQuery) selectPane(settingsState.settingsPane)
  selectPage(value)
  refreshContent()
  if (value === 'updates' && (!updates.releases || updates.releaseFailed)) checkUpdates()
  setFilters()
  render(false, true)
  content.scrollTop = value === 'settings' ? 0 : positions.get(value) || 0
  slideMarker(value, previous.top)
}

function updateChrome(navigating: boolean) {
  if (!navigating) noticeCount()
  const s = current()
  const { fresh, previous, total, compact, status, checked, issue } = serverReading(serverState)
  const saved = serverState.servers.length > 0
  const oldCount = $('status')!.textContent
  runtime.frame({
    page: windowState.page, server: s,
    serverName: s?.name || (preference('server') && saved ? 'Недоступен' : '—'),
    hasData: fresh, total, status, title: previous && issue ? issue + ' · ' + checked : checked,
    checkedAt: !saved && serverState.offline ? 'Нет данных' : compact,
    lastSuccess: checked, offline: serverState.offline || previous,
  } satisfies Frame)
  launchStatus()
  if (oldCount !== status && !document.body.classList.contains('still'))
    $('status')!.animate([{ opacity: 0.3 }, { opacity: 1 }], 220)
  if (windowState.page === 'home' && !windowState.inTray) updateSidebar(s)
}

const pages = { home: homepage, profile: showProfile, settings: showSettings,
  updates: showUpdates, servers: showServers, news: showNews } satisfies Record<Page, () => void>

export function render(chromeOnly = false, navigating = false) {
  updateChrome(navigating)
  if (chromeOnly === true) return
  const next = windowState.page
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

  const focused = document.activeElement?.id
  const restore = same && (
    (next === 'home' && focused === 'retryHome') ||
    (next === 'news' && focused === 'retryNews') ||
    (next === 'updates' && (focused === 'checkRelease' || focused === 'refreshBlog' ||
      focused === 'retryBlog' || focused === 'retryRelease'))
  )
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
  if (restore) {
    // The retry action disappears on success. Stay in the same section.
    const target = document.getElementById(focused) ??
      (focused === 'retryRelease' ? document.getElementById('checkRelease')
        : focused === 'retryBlog' ? document.getElementById('refreshBlog')
        : focused === 'retryHome' ? content.querySelector<HTMLElement>('.bannerPage:not([inert]) .read')
        : focused === 'retryNews' ? content.querySelector<HTMLElement>('.newsList [aria-pressed=true]')
        : null)
    target?.focus({ preventScroll: true })
  }
}
