import { runtime } from '../../ui/core/runtime.js'
import { portalMessage } from '../../ui/domain/portalStatus.js'
import { lastSuccess } from '../../ui/screens/serverHistory.js'
import { updateSidebar } from '../features/home/summary'
import { $, content } from '../../ui/core/dom.js'
import { state } from '../../ui/core/state.js'
import { checkUpdates } from '../../ui/screens/releases.js'
import { animatePage } from '../../ui/shell/desktop.js'
import { noticeCount } from '../../ui/shell/notifications.js'
import { current } from '../../ui/core/select.js'
import { preference } from '../../ui/core/storage.js'
import { showServers } from '../../ui/screens/servers.js'
import { launchStatus } from '../../ui/shell/launch.ts'
import { num } from '../../ui/core/format.js'
import { showUpdates } from '../../ui/screens/updates.js'
import { stopCoverTimer, feedKey, rememberStrip, homepage, showNews, sameReader } from '../../ui/screens/news.js'
import { showSettings } from '../../ui/screens/settings.js'
import { hideProfile, showProfile } from '../../ui/screens/profile.js'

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
  if (value === 'updates' && (!state.releases || state.releaseFailed)) checkUpdates()
  state.serverFilter = ''
  state.favoritesOnly = false
  state.slotsOnly = false
  render(false, true)
  content.scrollTop = value === 'settings' ? 0 : positions.get(value) || 0
  animatePage()
  slideMarker(value, previous.top)
}

// Preserve keyboard focus when a settings model changes under the user.
function restoreSettingsFocus() {
  const active = document.activeElement
  if (active instanceof HTMLInputElement && active.matches('.subnav input')) {
    const { selectionStart, selectionEnd } = active
    return () => {
      const field = document.querySelector<HTMLInputElement>('.subnav input')
      field?.focus({ preventScroll: true })
      field?.setSelectionRange(selectionStart, selectionEnd)
    }
  }
  const pref = active?.closest('.settingsPane .pref')
  const key = pref?.querySelector('.prefText b')?.textContent
  if (!pref || !key || !(active instanceof HTMLElement)) return
  const controls = 'button,input,select'
  const index = [...pref.querySelectorAll(controls)].indexOf(active)
  if (index < 0) return
  return () => {
    const row = [...document.querySelectorAll('.settingsPane:not([hidden]) .pref:not([hidden])')]
      .find(item => item.querySelector('.prefText b')?.textContent === key)
    const next = row?.querySelectorAll<HTMLElement>(controls)[index]
    const fallback = row?.querySelector<HTMLElement>('.uiTabs .chosen,select')
    const visible = next?.getClientRects().length ? next : fallback
    if (visible?.getClientRects().length) visible.focus({ preventScroll: true })
    else row?.querySelector('select')?.focus({ preventScroll: true })
  }
}

function updateChrome(navigating: boolean) {
  if (!navigating) noticeCount()
  const s = current()
  const hasData = !!state.servers.length && !state.offline
  const total = hasData ? state.servers.reduce((sum, item) => sum + item.players, 0) : 0
  const saved = state.servers.length > 0
  const last = lastSuccess()
  const issue = state.offline ? portalMessage(state.serverIssue) : ''
  const oldCount = $('status')!.textContent
  const status = state.offline
    ? state.serverIssue === 'network' ? (saved ? 'Сохранённый список' : 'Список недоступен') : issue
    : hasData ? num(total) + ' онлайн' : 'Получаем данные…'
  runtime.frame({
    page: state.page, server: s,
    serverName: s?.name || (preference('server') && saved ? 'Недоступен' : '—'),
    hasData, total: hasData ? total : undefined, status, title: state.offline && saved ? issue + ' · ' + last : issue,
    checkedAt: state.offline ? (saved ? 'Копия' : 'Нет данных') :
      state.lastRefresh ? new Date(state.lastRefresh).toLocaleTimeString('ru') : '',
    lastSuccess: last, offline: state.offline,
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
    if (next === 'servers' || next === 'profile') return pages[next]()
  }

  const restore = same && next === 'settings' ? restoreSettingsFocus() :
    same && next === 'updates' && document.activeElement?.id === 'checkRelease'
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
