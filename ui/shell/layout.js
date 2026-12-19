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
import { counter, serverBadge, showServers } from '../screens/servers.js'
import { launchStatus } from './launch.js'
import { num } from '../core/format.js'
import { pages } from '../core/navigation.js'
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
  document.querySelectorAll('.movingMark').forEach((el) => el.remove())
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
  if (!document.body.classList.contains('still')) {
    const delta = previous.top - $(state.page).getBoundingClientRect().top
    if (delta === 0) return
    const marker = document.createElement('span')
    marker.className = 'movingMark'
    $(state.page).append(marker)
    marker
      .animate([{ transform: 'translateY(' + delta + 'px)' }, { transform: 'translateY(0)' }], {
        duration: 210,
        easing: 'ease-out',
      })
      .finished.then(() => marker.remove())
  }
}
let badgeKey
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
  $('name').textContent = s?.name || (preference('server') && state.servers.length ? 'Недоступен' : '—')
  const hasData = !!state.servers.length && !state.offline
  const key = s && JSON.stringify([s.id,s.name,s.icon])
  if (key !== badgeKey) {
    badgeKey = key
    $('select').querySelector('.serverBadge')?.remove()
    if (s) $('select').prepend(serverBadge(s))
  }
  launchStatus()
  $('status').classList.toggle('on', hasData)
  const time = $('serverTime')
  const checkedAt = state.lastRefresh && new Date(state.lastRefresh).toLocaleTimeString('ru')
  time.textContent = state.offline ? 'Копия' : checkedAt || ''
  if (state.offline && !state.servers.length) time.textContent = 'Нет данных'
  time.classList.toggle('lost', state.offline)
  time.title = lastSuccess()
  const total = hasData ? state.servers.reduce((sum, item) => sum + item.players, 0) : 0
  const oldCount = $('status').textContent
  if (state.offline) {
    const issue = portalMessage(state.serverIssue)
    const saved = state.servers.length > 0
    $('status').title = saved ? issue + ' · ' + lastSuccess() : issue
    $('status').textContent = state.serverIssue === 'network'
      ? (saved ? 'Сохранённый список' : 'Список недоступен')
      : issue
  } else {
    $('status').title = ''
    $('status').textContent = hasData ? num(total) + ' онлайн' : 'Получаем данные…'
  }
  if (oldCount !== $('status').textContent && !document.body.classList.contains('still'))
    $('status').animate([{ opacity: 0.3 }, { opacity: 1 }], 220)
  for (const id of pages) {
    $(id).classList.toggle('active', id === state.page)
    if (id === state.page) $(id).setAttribute('aria-current','page')
    else $(id).removeAttribute('aria-current')
  }
  if (hasData) counter($('status'), total)
  else delete $('status').dataset.count
  if (state.page === 'home' && !state.inTray) updateSidebar(s)
  if (chromeOnly === true) return
  const scroll = content.scrollTop
  rememberStrip()
  document
    .querySelector('main')
    .classList.toggle('wide', ['updates', 'settings', 'profile', 'news', 'servers'].includes(state.page))
  if (state.page === 'home' && content.querySelector('.headline')?.dataset.feed === feedKey()) return
  if (state.page === 'news' && sameReader()) return
  content.onscroll = null
  stopCoverTimer()
  runtime.controls.clear()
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
