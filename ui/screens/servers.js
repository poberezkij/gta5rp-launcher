import { state } from '../core/state.js'
import { num } from '../core/format.js'
import { button, content, heading, icon, node, toast } from '../core/dom.js'
import { refreshPing } from '../shell/launch.js'
import { navigate, render, toggle } from '../core/navigation.js'
import { current } from '../core/select.js'

function counter(el, value) {
  const from = Number(el.dataset.count)
  el.dataset.count = value
  if (
    !Number.isFinite(from) ||
    from === value ||
    document.body.classList.contains('still') ||
    state.inTray ||
    document.hidden
  )
    return
  const begin = performance.now()
  function frame(time) {
    if (el.dataset.count !== String(value) || state.offline) return
    const t = Math.min(1, Math.max(0, (time - begin) / 320))
    el.textContent = num(Math.round(value + (from - value) * (1 - t) ** 3)) + ' онлайн'
    if (t < 1) requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}
function choose(item) {
  if (state.pendingServer) return toast('Идёт запуск ' + state.pendingServer)
  state.retry = false
  localStorage.server = item.id
  refreshPing()
  navigate('home')
}
const serverMarks = {
  mirror:
    '<path d="M12 3Q16 -1 20 3L22 5Q28 6 26 12Q30 16 26 20Q28 26 22 27L20 29Q16 33 12 29L10 27Q4 26 6 20Q2 16 6 12Q4 6 10 5Z"/><ellipse cx="16" cy="16" rx="8" ry="12" fill="#ad6424"/><ellipse cx="16" cy="16" rx="7" ry="11" fill="#83d7fa"/><path d="M10 14L18 6Q21 7 22 10L10 22ZM13 24L22 15V18L15 26Z" fill="#dcf7ff"/>',
  chiliad:
    '<path d="M1 27L11 9L14 14L20 3L31 27H23L20 22L17 27Z"/><path d="M20 3L14 14L18 12L20 15L22 12L25 14Z" fill="#ffdf88"/><path d="M4 27L11 15L8 27ZM13 27L20 16L16 27Z" fill="#b6630b"/>',
  blaine:
    '<path d="M24 8C16 -1 7 6 13 13S28 20 23 25S5 28 6 23S13 19 16 22" fill="none" stroke="#ffac0b" stroke-width="5" stroke-linecap="round"/><path d="M19 5Q23 3 28 7L30 12L23 13L19 9Z"/><circle cx="25" cy="8" r="1.25" fill="#512b08"/><path d="M28 12L29 16L26 18M29 16L31 17" stroke="#ffad15" stroke-width="1.4" fill="none"/>',
  downtown:
    '<path d="M3 29V8L17 3V29ZM19 29V12L29 15V29Z"/><path stroke="#905318" stroke-width="2" d="M8 11V25M12 10V25M23 18V25"/>',
  eclipse:
    '<circle cx="19" cy="16" r="12"/><path d="M13 3a13 13 0 0 0 0 26A16 16 0 0 1 13 3Z" fill="#ffc955"/>',
  rockford:
    '<path d="M1 12L8 5H24L31 12L16 28Z"/><path d="M2 12H30M13 5L10 12L16 28L22 12L19 5" stroke="#82420a" stroke-width="2" fill="none"/>',
  redwood: '<path d="M16 1L8 13H11L5 22H14V28H9V30H23V28H18V22H27L21 13H24Z"/>',
  murrieta:
    '<path d="M16 12C6 5 0 15 6 24Q10 31 16 29Q22 31 26 24C32 15 26 5 16 12ZM16 9Q18 1 28 2Q26 10 16 9ZM14 9Q5 9 4 2Q13 2 14 9Z"/>',
}
function serverBadge(item) {
  const badge = node('span', item.name.slice(0, 1), 'serverBadge')
  badge.setAttribute('aria-hidden', 'true')
  const mark = serverMarks[item.name.toLowerCase()]
  if (typeof mark === 'string') {
    badge.innerHTML =
      '<svg viewBox="0 0 32 32" fill="#ffb410" xmlns="http://www.w3.org/2000/svg">' + mark + '</svg>'
    return badge
  }
  if (/^https:\/\/gta5rp\.com\/sidico\/\d+\.png(?:\?v=\d+)?$/.test(item.icon)) {
    const img = node('img')
    img.alt = ''
    img.referrerPolicy = 'no-referrer'
    img.onload = () => badge.replaceChildren(img)
    img.src = item.icon
  }
  return badge
}
function starFor(item) {
  const active = state.favorites.has(item.id)
  const star = button(
    '',
    () => {
      if (!state.favorites.delete(item.id)) state.favorites.add(item.id)
      localStorage.favorites = JSON.stringify([...state.favorites])
      render()
    },
    active ? 'star marked' : 'star',
  )
  star.append(icon('star'))
  star.setAttribute('aria-pressed', String(active))
  star.setAttribute('aria-label', active ? 'Убрать из избранного' : 'В избранное')
  return star
}
function track(item) {
  const percent =
    state.offline || !item.online ? 0 : Math.min(100, (item.players / Math.max(1, item.max)) * 100)
  const el = node('div', '', percent >= 80 ? 'track high' : 'track')
  const bar = node('i')
  bar.style.width = percent + '%'
  el.append(bar)
  return el
}
function showServers() {
  const tools = node('div', '', 'tools'),
    input = node('input'),
    rows = node('div')
  input.type = 'search'
  input.placeholder = 'Поиск сервера'
  input.value = state.serverFilter
  input.oninput = () => {
    state.serverFilter = input.value
    draw()
  }
  const favorites = button(
    'Избранное',
    () => {
      state.favoritesOnly = !state.favoritesOnly
      favorites.classList.toggle('active', state.favoritesOnly)
      draw()
    },
    state.favoritesOnly ? 'active' : '',
  )
  favorites.prepend(icon('star'))
  favorites.id = 'favorites'
  tools.append(input, favorites)
  content.append(
    heading('Выбор сервера', 'Назад  ·  Esc', () => toggle(false)),
    tools,
    rows,
  )
  function draw() {
    rows.replaceChildren()
    for (const item of [...state.servers].sort(
      (a, b) => Number(state.favorites.has(b.id)) - Number(state.favorites.has(a.id)),
    )) {
      if (
        (state.favoritesOnly && !state.favorites.has(item.id)) ||
        !item.name.toLowerCase().includes(state.serverFilter.trim().toLowerCase())
      )
        continue
      const row = node('div', '', 'row' + (item.id === current().id ? ' selected' : ''))
      const pick = button(item.name, () => choose(item))
      pick.prepend(serverBadge(item))
      pick.append(
        node(
          'small',
          state.offline ? '—' : item.online ? num(item.players) + ' / ' + num(item.max) : 'Недоступен',
        ),
      )
      row.append(pick, starFor(item))
      rows.append(row)
    }
    if (!rows.childElementCount)
      rows.append(node('p', state.servers.length ? 'Нет подходящих серверов' : 'Список недоступен'))
  }
  draw()
}

export { choose, counter, serverBadge, showServers, track }
