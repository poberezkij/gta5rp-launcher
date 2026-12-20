import { runtime } from '../core/runtime.js'
import { appStorage as localStorage, savePreference } from '../core/storage.js'
import { canRefresh, measure } from '../core/probes.js'
import { checkSlots, configureSlots, threshold } from './slotWatch.js'
import { measuredPing, pingSummary } from '../domain/serverInsights.js'
import { lastSuccess, localPopulation, showHistory } from './serverHistory.js'
import { post } from '../core/bridge.js'
import { portalMessage } from '../domain/portalStatus.js'
import { sample, reorder } from '../domain/population.js'
import { state } from '../core/state.js'
import { $, content, toast } from '../core/dom.js'
import { refreshPing } from '../shell/launch.ts'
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
  showServers()
}
function move(id, target) {
  const next = reorder(state.favorites, id, target)
  if (next === state.favorites) return
  savePreference('favorites', JSON.stringify([...next]))
  state.favorites = next
  showServers()
  const row = [...content.querySelectorAll('.row[data-favorite]')].find(el => el.dataset.favorite === id)
  row?.querySelector('.dragFavorite')?.focus({ preventScroll: true })
  row?.scrollIntoView({ block: 'nearest' })
}
let order = 'favorites'
let lastProbe = -Infinity
const wantsPing = () => order === 'ping' || localStorage.ping === 'true'
function latency(item) {
  return { value: measuredPing(state, item), summary: pingSummary(item.id) }
}
export function displayLatency(id) {
  const item = state.servers.find(s => s.id === id)
  if (item && wantsPing()) runtime?.serversUi.latency(id, latency(item))
}
export function collect(list) {
  try {
    savePreference('population', JSON.stringify(sample(localPopulation(), list, Date.now())))
  } catch {}
  checkSlots(list)
}
export function probe() {
  if (!wantsPing() || !canRefresh() || state.page !== 'servers' || !state.servers.length ||
      performance.now() - lastProbe < 29000 || state.offline) return
  lastProbe = performance.now()
  for (const server of state.servers) if (server.online) measure(server.id)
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
    loading: !state.offline && !state.lastRefresh && !state.servers.length,
    issue: state.offline ? portalMessage(state.serverIssue) : '',
    history: localPopulation(),
    query: state.serverFilter,
    slotsOnly: state.slotsOnly,
    favoritesOnly: state.favoritesOnly,
    latency, threshold,
  }, actions)
}

const actions = {
  choose, favorite, move, showHistory, configureSlots,
  refresh: () => $('refresh').click(),
  retry: () => post('refresh'),
  back: () => toggle(false),
  sort: key => {
    if (key === order) return
    order = key
    showServers()
    content.querySelector('.tools .segments .chosen')?.focus({ preventScroll: true })
  },
  filter(query, slots, favorites) {
    state.serverFilter = query
    state.slotsOnly = slots
    state.favoritesOnly = favorites
  },
}

export { choose, showServers }
