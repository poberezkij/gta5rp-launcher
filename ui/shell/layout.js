import { byFavorite } from '../domain/population.js'
import { $, button, content, icon, node } from '../core/dom.js'
import { state } from '../core/state.js'
import { checkUpdates } from '../screens/releases.js'
import { post } from '../core/bridge.js'
import { animatePage } from './desktop.js'
import { noticeCount } from './notifications.js'
import { current } from '../core/select.js'
import { choose, counter, serverBadge, showServers, track } from '../screens/servers.js'
import { launchStatus } from './launch.js'
import { clean, num, stamp } from '../core/format.js'
import { pages } from '../core/navigation.js'
import { gameArticles, showUpdates } from '../screens/updates.js'
import { feedKey, rememberStrip, homepage, showNews, sameReader } from '../screens/news.js'
import { showSettings } from '../screens/settings.js'
import { showProfile } from '../screens/profile.js'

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
  if (state.page === 'settings') post('system')
  state.choosing = value === 'servers'
  state.serverLife = false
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
let sidebarKey
function render(chromeOnly = false) {
  CSS.highlights?.delete('match')
  const search = document.activeElement.matches('.tools input[type=search]') ? document.activeElement : null
  const range = search && [search.selectionStart, search.selectionEnd]
  const restoreFocus = document.activeElement.matches('.subnav input')
  const cursor = restoreFocus ? document.activeElement.selectionStart : 0
  noticeCount()
  const s = current()
  $('name').textContent = s?.name || (localStorage.server && state.servers.length ? 'Недоступен' : '—')
  const hasData = !!state.servers.length && !state.offline
  $('select').querySelector('.serverBadge')?.remove()
  if (s) $('select').prepend(serverBadge(s))
  launchStatus()
  $('status').classList.toggle('on', hasData)
  const time = $('serverTime')
  const checkedAt = state.lastRefresh && new Date(state.lastRefresh).toLocaleTimeString('ru')
  time.textContent = state.offline ? 'Нет связи' : checkedAt || ''
  time.classList.toggle('lost', state.offline)
  time.dataset.tip = checkedAt ? 'Последние данные в ' + checkedAt : 'Ожидание данных'
  const oldCount = $('status').textContent
  $('status').textContent = state.offline
    ? 'Данные недоступны'
    : hasData
      ? num(state.servers.reduce((a, b) => a + b.players, 0)) + ' онлайн'
      : 'Получаем данные…'
  if (oldCount !== $('status').textContent && !document.body.classList.contains('still'))
    $('status').animate([{ opacity: 0.3 }, { opacity: 1 }], 220)
  for (const id of pages) {
    $(id).classList.toggle('active', id === state.page)
    if (id === state.page) $(id).setAttribute('aria-current','page')
    else $(id).removeAttribute('aria-current')
  }
  if (hasData)
    counter(
      $('status'),
      state.servers.reduce((a, b) => a + b.players, 0),
    )
  const key = JSON.stringify([state.servers, state.offline, [...state.favorites]])
  if (key !== sidebarKey) {
    sidebarKey = key
    const counts = new Map(
      [...$('short').children].map((el) => [
        el.dataset.id,
        el.querySelector(':scope > span')?.dataset.count,
      ]),
    )
    const widths = new Map(
      [...$('short').children].map((el) => [el.dataset.id, el.querySelector('.track i').style.width]),
    )
    $('short').replaceChildren()
    for (const item of [...state.servers].sort(byFavorite(state.favorites))) {
      const quick = button('', () => choose(item), 'quick' + (item.id === s?.id ? ' selected' : ''))
      quick.append(
        node('b', item.name),
        node('span', state.offline || !item.online ? '—' : num(item.players) + ' / ' + num(item.max)),
        track(item),
      )
      if (state.favorites.has(item.id)) quick.firstChild.prepend(icon('star'))
      quick.firstChild.prepend(serverBadge(item))
      quick.dataset.id = item.id
      $('short').append(quick)
      if (item.online && !state.offline) {
        const number = quick.querySelector(':scope > span')
        if (counts.has(item.id)) number.dataset.count = counts.get(item.id)
        counter(number, item.players, ' / ' + num(item.max))
      }
      const bar = quick.querySelector('.track i'),
        from = widths.get(item.id)
      if (
        from &&
        from !== bar.style.width &&
        state.page === 'home' &&
        !document.body.classList.contains('still')
      )
        bar.animate([{ width: from }, { width: bar.style.width }], { duration: 380, easing: 'ease-out' })
    }
  }
  for (const quick of $('short').children) {
    const active = quick.dataset.id === String(s?.id)
    quick.classList.toggle('selected', active)
    quick.setAttribute('aria-pressed', String(active))
  }
  if (chromeOnly === true) return
  const scroll = content.scrollTop
  rememberStrip()
  content.onscroll = null
  document
    .querySelector('main')
    .classList.toggle('wide', ['updates', 'settings', 'profile', 'news', 'servers'].includes(state.page))
  const latest = $('latest')
  const item = gameArticles()?.[0]
  latest.hidden = !item
  if (item) {
    latest.replaceChildren(
      node('small', (item.lines ? 'Dev Blog · ' : 'Новости · ') + stamp(item.date)),
      node('b', clean(item.title), 'lastPatch'),
      node('small', item.count ? item.count + ' изм.' : 'История обновлений'),
    )
    latest.lastChild.append(icon('arrow-up-right'))
    latest.onclick = () => {
      state.archiveYear = ''
      state.archivePage = 0
      state.updatesTab = 'game'
      if (item.lines) state.expanded.set(item.id, true)
      navigate('updates')
    }
  }
  if (state.page === 'home' && content.querySelector('.headline')?.dataset.feed === feedKey()) return
  if (state.page === 'news' && sameReader()) return
  const life = content.querySelector('.lifePage')
  if (life) {
    if (state.choosing && state.serverLife) return life.updateSelection()
    life.dispose()
  }
  content.onscroll = null
  content.replaceChildren()
  if (state.page === 'settings') {
    showSettings()
    content.scrollTop = scroll
    if (restoreFocus) {
      const input = content.querySelector('.subnav input')
      input.focus({ preventScroll: true })
      input.setSelectionRange(cursor, cursor)
    }
    return
  }
  if (state.page === 'profile') {
    showProfile()
    content.scrollTop = scroll
    return
  }
  if (state.page === 'updates') {
    showUpdates()
    content.scrollTop = scroll
    return
  }
  if (state.choosing) {
    showServers()
    if (search && !state.serverLife) {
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
