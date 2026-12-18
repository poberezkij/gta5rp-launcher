import { grip } from './reorder.js'
import { storedArray } from '../core/storage.js'
import { post } from '../core/bridge.js'
import { sample, hourly, free, byFavorite, populationSummary, recentChange } from '../domain/population.js'
import { state } from '../core/state.js'
import { num } from '../core/format.js'
import { button, content, heading, icon, node, toast, segments } from '../core/dom.js'
import { refreshPing } from '../shell/launch.js'
import { navigate, render, toggle } from '../core/navigation.js'
import { current } from '../core/select.js'

function counter(el, value, suffix = ' онлайн') {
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
    el.textContent = num(Math.round(value + (from - value) * (1 - t) ** 3)) + suffix
    if (t < 1) requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}
function choose(item) {
  if (state.pendingServer) return toast('Идёт запуск ' + state.pendingServer)
  state.retry = false
  localStorage.server = item.id
  refreshPing()
  if (state.page === 'home') render(true)
  else navigate('home')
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
let order = 'favorites'
let lastProbe = 0
const wantsPing = () => order === 'ping' || localStorage.ping === 'true'
export function displayLatency(id) {
  for (const badge of content.querySelectorAll('[data-latency]')) {
    if (badge.dataset.latency !== id) continue
    const item = state.servers.find(s => s.id === id)
    const value = !state.offline && item?.online && Date.now() - state.measuredAt[id] < 90000
      ? state.timings[id] : null
    badge.textContent = value == null ? '—' : value + ' мс'
    badge.style.color = value == null ? 'var(--hint)' : value < 70 ? 'var(--good)' : value < 140 ? 'var(--warn)' : 'var(--bad)'
    badge.dataset.measured = state.measuredAt[id] || ''
  }
}
const watched = new Set()
export function collect(list) {
  watched.clear()
  for (const id of storedArray('watchSlots')) watched.add(id)
  try {
    localStorage.population = JSON.stringify(sample(storedArray('population'), list, Date.now()))
  } catch {}
  const freed = []
  for (const item of list)
    if (watched.has(item.id) && free(item)) {
      freed.push(item.id)
      watched.delete(item.id)
      const alert = {
        title: item.name + ' · есть свободные места',
        date: new Date().toISOString(),
        id: 'slot-' + item.id + '-' + Date.now(),
        server: item.id,
      }
      localStorage.slotAlerts = JSON.stringify([alert, ...storedArray('slotAlerts')].slice(0, 5))
      toast(alert.title)
    }
  if (state.inTray && freed.length) post('slotsFree:' + freed.slice(0, 8).join(',')).finally(syncWatch)
  else syncWatch()
}
function syncWatch() {
  localStorage.watchSlots = JSON.stringify([...watched])
  post(watched.size ? 'watchSlots' : 'stopSlots')
}
export function probe() {
  if (!wantsPing() || state.inTray || state.page !== 'servers' || !state.servers.length ||
      Date.now() - lastProbe < 29000 || state.offline) return
  lastProbe = Date.now()
  Promise.all(state.servers.filter((s) => s.online).map((s) => post('ping:' + s.id))).then(() => {
    if (state.page === 'servers' && order === 'ping') render()
  })
}
function showServers() {
  const tools = node('div', '', 'tools'),
    input = node('input'),
    rows = node('div')
  input.type = 'search'
  input.placeholder = 'Поиск сервера'
  input.setAttribute('aria-label', input.placeholder)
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
      favorites.setAttribute('aria-pressed', String(state.favoritesOnly))
      draw()
    },
    state.favoritesOnly ? 'active' : '',
  )
  favorites.prepend(icon('star'))
  favorites.id = 'favorites'
  favorites.setAttribute('aria-pressed', String(state.favoritesOnly))
  const slots = button('Есть места', () => {
    state.slotsOnly = !state.slotsOnly
    slots.setAttribute('aria-pressed', String(state.slotsOnly))
    draw()
  }, 'availableSlots')
  slots.prepend(icon('circle-check'))
  slots.setAttribute('aria-pressed', String(state.slotsOnly))
  const sort = segments({ favorites: '★', online: 'Онлайн', ping: 'Пинг' }, order, (key) => {
    order = key
    render()
  })
  sort.firstChild.setAttribute('aria-label', 'Избранные сверху')
  probe()
  tools.append(input, sort, slots, favorites)
  const samples = storedArray('population')
  const now = Date.now()
  content.append(
    heading('Выбор сервера', 'Назад  ·  Esc', () => toggle(false)),
    tools,
    node('small', 'Онлайн за 24 часа · изменение за 15 минут · наведите на график для подробностей', 'sparkHelp'),
    rows,
  )
  function draw() {
    rows.replaceChildren()
    const favoriteOrder = byFavorite(state.favorites)
    for (const item of [...state.servers].sort((a, b) =>
      order === 'online'
        ? b.players - a.players
        : order === 'ping'
          ? (state.timings[a.id] ?? Infinity) - (state.timings[b.id] ?? Infinity)
          : favoriteOrder(a, b),
    )) {
      if (
        (state.slotsOnly && (state.offline || !free(item))) ||
        (state.favoritesOnly && !state.favorites.has(item.id)) ||
        !item.name.toLowerCase().includes(state.serverFilter.trim().toLowerCase())
      )
        continue
      const row = node('div', '', 'row' + (item.id === current()?.id ? ' selected' : ''))
      const pick = button(item.name, () => choose(item))
      pick.prepend(serverBadge(item))
      const pct = item.max ? Math.min(100, Math.round((100 * item.players) / item.max)) : 0
      const bars = node('span', '', 'spark')
      const points = hourly(samples, item.id, now)
      bars.dataset.tip = populationSummary(samples, item.id, now)
      bars.dataset.graph = JSON.stringify(points)
      bars.dataset.capacity = item.max
      for (const val of points) {
        const tick = node('span')
        tick.style.height =
          val == null ? '2px' : Math.max(3, Math.min(100, (val * 100) / Math.max(item.max, 1))) + '%'
        tick.classList.toggle('unknown', val == null)
        bars.append(tick)
      }
      const status = node(
        'small',
        state.offline
          ? '—'
          : item.online
            ? num(item.players) + ' / ' + num(item.max) + ' · ' + pct + '%'
            : 'Недоступен',
      )
      if (item.online && !state.offline && pct >= 80)
        status.style.color = pct >= 95 ? 'var(--bad)' : 'var(--warn)'
      const remaining = free(item) && !state.offline ? 'Свободно мест: ' + num(item.max - item.players) + ' · ' : ''
      status.dataset.tip = remaining + populationSummary(samples, item.id, now)
      const delta = !state.offline && item.online ? recentChange(samples, item.id, item.players, now) : null
      const trend = node('span', delta === null ? '—' : (delta > 0 ? '+' : '') + num(delta), 'trend')
      trend.dataset.tip = delta === null ? 'Недостаточно данных за 15 минут' : 'Изменение онлайна за 15 минут'
      if (delta) trend.style.color = delta > 0 ? 'var(--good)' : 'var(--warn)'
      const count = node('span', '', 'serverCount')
      const places = !state.offline && item.online && item.max
        ? 'Свободно ' + num(Math.max(0, item.max - item.players)) : ''
      count.append(status)
      if (places) count.append(node('span', places))
      pick.append(bars, trend, count)
      if (wantsPing()) {
        const latency = node('span', '', 'latency')
        latency.dataset.tip = 'ICMP · время ответа узла'
        latency.dataset.latency = item.id
        pick.append(latency)
      }
      row.append(pick)
      if (order === 'favorites' && state.favorites.has(item.id) && state.favorites.size > 1)
        row.append(grip(item, row, rows))
      if (watched.has(item.id) || (!state.offline && item.online && item.max && !free(item))) {
        const bell = button(
          '',
          () => {
            if (!watched.delete(item.id)) watched.add(item.id)
            syncWatch()
            draw()
          },
          watched.has(item.id) ? 'star marked' : 'star',
        )
        bell.append(icon('bell'))
        bell.setAttribute(
          'aria-label',
          watched.has(item.id) ? 'Отменить уведомление' : 'Сообщить о свободном месте',
        )
        row.append(bell)
      }
      row.append(starFor(item))
      rows.append(row)
      if (wantsPing()) displayLatency(item.id)
    }
    if (!rows.childElementCount) {
      const unavailable = !state.servers.length || (state.offline && state.slotsOnly)
      const empty = node('div', '', 'serverEmpty')
      empty.append(node('span', unavailable ? 'Нет свежих данных о серверах' : 'Нет подходящих серверов'))
      empty.append(unavailable ? button('Повторить', () => post('refresh')) : button('Сбросить фильтры', () => {
        state.serverFilter = ''
        state.slotsOnly = state.favoritesOnly = false
        render()
        content.querySelector('.tools input').focus()
      }))
      rows.append(empty)
    }
  }
  draw()
}

export { choose, counter, serverBadge, showServers, track }
