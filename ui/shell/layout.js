import { runtime } from '../core/runtime.js'
import { portalMessage } from '../domain/portalStatus.js'
import { lastSuccess } from '../screens/serverHistory.js'
import { updateSidebar } from '../screens/homeSidebar.js'
import { $, content } from '../core/dom.js'
import { state } from '../core/state.js'
import { checkUpdates } from '../screens/releases.js'
import { animatePage } from './desktop.js'
import { noticeCount } from './notifications.js'
import { current } from '../core/select.js'
import { preference } from '../core/storage.js'
import { showServers } from '../screens/servers.js'
import { launchStatus } from './launch.js'
import { num } from '../core/format.js'
import { showUpdates } from '../screens/updates.js'
import { stopCoverTimer, feedKey, rememberStrip, homepage, showNews, sameReader } from '../screens/news.js'
import { showSettings } from '../screens/settings.js'
import { hideProfile, showProfile } from '../screens/profile.js'

const positions = new Map()
function navigate(value) {
  if (value === 'settings') {
    state.settingsPane = 'game'
    state.settingsQuery = ''
    if (state.page === 'settings') content.scrollTop = 0
  }
  if (state.page === value) {
    // Programmatic links may change the article or tab inside the same section.
    if (value !== 'home') render()
    return
  }
  positions.set(state.page, content.scrollTop)
  const previous = $(state.page).getBoundingClientRect()
  state.settingsQuery = ''
  state.page = value
  if (state.page === 'updates' && (!state.releases || state.releaseFailed)) checkUpdates()
  state.choosing = value === 'servers'
  state.serverFilter = ''
  state.favoritesOnly = false
  state.slotsOnly = false
  render()
  content.scrollTop = value === 'settings' ? 0 : positions.get(value) || 0
  animatePage()
  runtime.slideMarker(state.page, previous.top)
}
function render(chromeOnly = false) {
  CSS.highlights?.delete('match')
  const search = document.activeElement.matches('.tools input[type=search]') ? document.activeElement : null
  const range = search && [search.selectionStart, search.selectionEnd]
  const restoreFocus = document.activeElement.matches('.subnav input')
  const cursor = restoreFocus && [document.activeElement.selectionStart, document.activeElement.selectionEnd]
  const focused = document.activeElement.closest('.settingsPane .pref')
  const rowKey = focused?.querySelector('.prefText b')?.textContent
  const control = focused && [...focused.querySelectorAll('button,input,select')].indexOf(document.activeElement)
  noticeCount()
  const s = current()
  const hasData = !!state.servers.length && !state.offline
  const total = hasData ? state.servers.reduce((sum, item) => sum + item.players, 0) : 0
  const saved = state.servers.length > 0
  const last = lastSuccess()
  const issue = state.offline ? portalMessage(state.serverIssue) : ''
  const oldCount = $('status').textContent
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
  })
  launchStatus()
  if (oldCount !== status && !document.body.classList.contains('still'))
    $('status').animate([{ opacity: 0.3 }, { opacity: 1 }], 220)
  if (state.page === 'home' && !state.inTray) updateSidebar(s)
  if (chromeOnly === true) return
  const scroll = content.scrollTop
  rememberStrip()
  if (state.page === 'home' && content.querySelector('.headline')?.dataset.feed === feedKey()) return
  if (state.page === 'news' && sameReader()) return
  content.onscroll = null
  stopCoverTimer()
  runtime.clearPage()
  if (state.page === 'profile') {
    showProfile()
    content.scrollTop = scroll
    return
  }
  hideProfile()
  content.replaceChildren()
  if (state.page === 'settings') {
    showSettings()
    content.scrollTop = scroll
    if (restoreFocus) {
      const input = content.querySelector('.subnav input')
      input.focus({ preventScroll: true })
      input.setSelectionRange(...cursor)
    } else if (rowKey && control >= 0) {
      const row = [...content.querySelectorAll('.settingsPane:not([hidden]) .pref:not([hidden])')]
        .find(item => item.querySelector('.prefText b')?.textContent === rowKey)
      const next = row?.querySelectorAll('button,input,select')[control]
      const visible = next?.getClientRects().length ? next
        : row?.querySelector('.uiTabs .chosen,select')
      if (visible?.getClientRects().length) visible.focus({ preventScroll: true })
      else row?.querySelector('select')?.focus({ preventScroll: true })
    }
    return
  }
  if (state.page === 'updates') {
    showUpdates()
    content.scrollTop = scroll
    return
  }
  if (state.choosing) {
    showServers()
    if (search) {
      const field = content.querySelector('.tools input')
      field.focus({ preventScroll: true })
      field.setSelectionRange(...range)
    }
    content.scrollTop = scroll
    return
  }
  if (state.page === 'home') return homepage()
  showNews()
}

export { navigate, render }
