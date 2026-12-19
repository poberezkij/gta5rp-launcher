import { runtime } from '../core/runtime.js'
import { appStorage as localStorage } from '../core/storage.js'
import { measure } from '../core/probes.js'
import { checkSlots, configureSlots, threshold } from './slotWatch.js'
import { pingSummary } from '../domain/serverInsights.js'
import { lastSuccess, showHistory } from './serverHistory.js'
import { savePreference, storedArray } from '../core/storage.js'
import { post } from '../core/bridge.js'
import { sample, reorder } from '../domain/population.js'
import { state } from '../core/state.js'
import { $, content, toast } from '../core/dom.js'
import { refreshPing } from '../shell/launch.js'
import { navigate, render, toggle } from '../core/navigation.js'
import { current } from '../core/select.js'

function choose(item) {
  if (state.pendingServer) return toast('Идёт запуск ' + state.pendingServer)
  state.retry = false
  savePreference('server', item.id)
  refreshPing()
  if (state.page === 'home') render(true)
  else navigate('home')
}
function favorite(id) {
  if (!state.favorites.delete(id)) state.favorites.add(id)
  savePreference('favorites', JSON.stringify([...state.favorites]))
  render()
}
function move(id, target) {
  const next = reorder(state.favorites, id, target)
  if (next === state.favorites) return
  savePreference('favorites', JSON.stringify([...next]))
  state.favorites = next
  render()
  const row = [...content.querySelectorAll('.row[data-favorite]')].find(el => el.dataset.favorite === id)
  row?.querySelector('.dragFavorite')?.focus({ preventScroll: true })
  row?.scrollIntoView({ block: 'nearest' })
}
let order = 'favorites'
let lastProbe = 0
const wantsPing = () => order === 'ping' || localStorage.ping === 'true'
function pingFor(item) {
  if (state.offline || !item?.online || !state.measuredAt[item.id] || Date.now() - state.measuredAt[item.id] >= 90000) return null
  return state.timings[item.id] ?? null
}
function latency(item) {
  return { value: pingFor(item), summary: pingSummary(item.id) }
}
export function displayLatency(id) {
  const item = state.servers.find(s => s.id === id)
  if (item && wantsPing()) runtime?.serversUi.latency(id, latency(item))
}
export function collect(list) {
  try {
    savePreference('population', JSON.stringify(sample(storedArray('population'), list, Date.now())))
  } catch {}
  checkSlots(list)
}
export function probe() {
  if (!wantsPing() || state.inTray || state.page !== 'servers' || !state.servers.length ||
      Date.now() - lastProbe < 29000 || state.offline) return
  lastProbe = Date.now()
  Promise.all(state.servers.filter((s) => s.online).map((s) => measure(s.id))).then(() => {
    if (state.page === 'servers' && order === 'ping') render()
  })
}
function showServers() {
  probe()
  runtime.serversUi.show(content, {
    servers: state.servers,
    selected: current()?.id,
    favorites: state.favorites,
    order,
    ping: wantsPing(),
    checked: lastSuccess(),
    offline: state.offline,
    history: storedArray('population'),
    query: state.serverFilter,
    slotsOnly: state.slotsOnly,
    favoritesOnly: state.favoritesOnly,
    latency, threshold,
  }, {
    choose, favorite, move, showHistory, configureSlots,
    refresh: () => $('refresh').click(),
    retry: () => post('refresh'),
    back: () => toggle(false),
    sort: key => {
      if (key === order) return
      order = key
      render()
      content.querySelector('.tools .segments .chosen')?.focus({ preventScroll: true })
    },
    filter(query, slots, favorites) {
      state.serverFilter = query
      state.slotsOnly = slots
      state.favoritesOnly = favorites
    },
  })
}

export { choose, showServers }
