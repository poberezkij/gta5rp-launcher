import type { Actions, Server, Sort } from './model.ts'
import { runtime } from '../../core/runtime.ts'
import { appStorage as localStorage, savePreference } from '../../core/storage.ts'
import { canRefresh, measure } from '../../core/probes.ts'
import { checkSlots, configureSlots, threshold } from './slotWatch.ts'
import { measuredPing, pingSummary } from '../../domain/serverInsights.ts'
import { localPopulation, showHistory } from './historyController.ts'
import { post } from '../../bridge/commands.ts'
import { hasFreshServers, serverReading } from '../../domain/serverFreshness.ts'
import { sample, reorder } from '../../domain/population.ts'
import { state } from '../../core/state.ts'
import { $, content, toast } from '../../core/dom.ts'
import { refreshPing } from '../launch/controller.ts'
import { navigate, render, toggle } from '../../core/navigation.ts'
import { current } from '../../core/select.ts'

function choose(item: Pick<Server, 'id'>) {
  if (state.pendingServer) return toast('Идёт запуск ' + state.pendingServer)
  state.retry = false
  savePreference('server', item.id)
  refreshPing()
  if (state.page === 'home') render(true)
  else navigate('home')
}
function favorite(id: string) {
  if (!state.favorites.delete(id)) state.favorites.add(id)
  savePreference('favorites', JSON.stringify([...state.favorites]))
  showServers()
}
function move(id: string, target: string) {
  const next = reorder(state.favorites, id, target)
  if (next === state.favorites) return
  savePreference('favorites', JSON.stringify([...next]))
  state.favorites = next
  showServers()
  const row = [...content.querySelectorAll<HTMLElement>('.row[data-favorite]')].find(el => el.dataset.favorite === id)
  row?.querySelector<HTMLElement>('.dragFavorite')?.focus({ preventScroll: true })
  row?.scrollIntoView({ block: 'nearest' })
}
let order: Sort = 'favorites'
let lastProbe = -Infinity
const wantsPing = () => order === 'ping' || localStorage.ping === 'true'
function latency(item: Server) {
  return { value: hasFreshServers(state) ? measuredPing(state, item) : null, summary: pingSummary(item.id) }
}
export function displayLatency(id: string) {
  const item = state.servers.find(s => s.id === id)
  if (item && wantsPing()) runtime?.serversUi.latency(id, latency(item))
}
export function collect(list: readonly Server[]) {
  if (!hasFreshServers(state) || list !== state.servers) return
  try {
    savePreference('population', JSON.stringify(sample(localPopulation(), list, Date.now())))
  } catch {}
  void checkSlots(list)
}
export function probe() {
  if (!wantsPing() || !canRefresh() || state.page !== 'servers' || !hasFreshServers(state) ||
      performance.now() - lastProbe < 29000) return
  lastProbe = performance.now()
  for (const server of state.servers) if (server.online) void measure(server.id)
}
function showServers() {
  probe()
  const { checked, previous, snapshot, issue } = serverReading(state)
  runtime.serversUi.show(content, {
    servers: state.servers,
    selected: current()?.id,
    favorites: state.favorites,
    order,
    ping: wantsPing(),
    checked, previous, snapshot, issue,
    loading: !state.offline && !state.lastRefresh && !state.servers.length,
    history: localPopulation(),
    query: state.serverFilter,
    slotsOnly: state.slotsOnly,
    favoritesOnly: state.favoritesOnly,
    latency, threshold,
  }, actions)
}

const actions: Actions = {
  choose, favorite, move, showHistory, configureSlots,
  refresh: () => $('refresh').click(),
  retry: () => post('refresh'),
  back: () => toggle(false),
  sort: key => {
    if (key === order) return
    order = key
    showServers()
    content.querySelector<HTMLElement>('.tools .segments .chosen')?.focus({ preventScroll: true })
  },
  filter(query, slots, favorites) {
    state.serverFilter = query
    state.slotsOnly = slots
    state.favoritesOnly = favorites
  },
}

export { choose, showServers }
