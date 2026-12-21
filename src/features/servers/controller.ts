import type { Actions, Server, Sort } from './model.ts'
import { runtime } from '../../core/runtime.ts'
import { appStorage as localStorage, savePreference } from '../../core/storage.ts'
import { canRefresh, measure } from './probes.ts'
import { checkSlots, configureSlots, threshold } from './slotWatch.ts'
import { measuredPing, pingSummary } from '../../domain/serverInsights.ts'
import { localPopulation, showHistory } from './historyController.ts'
import { post } from '../../bridge/commands.ts'
import { hasFreshServers, serverReading } from '../../domain/serverFreshness.ts'
import { sample } from '../../domain/population.ts'
import { launch, clearLaunchRetry } from '../launch/session.ts'
import { serverState, toggleFavorite, moveInList, setFilters } from './state.ts'
import { windowState } from '../../core/windowState.ts'
import { $, content, toast } from '../../core/dom.ts'
import { refreshPing } from '../launch/controller.ts'
import { navigate, render, toggle } from '../../core/navigation.ts'
import { current } from '../launch/select.ts'

function choose(item: Pick<Server, 'id'>) {
  if (launch.pendingServer) return toast('Идёт запуск ' + launch.pendingServer)
  clearLaunchRetry()
  savePreference('server', item.id)
  refreshPing()
  if (windowState.page === 'home') render(true)
  else navigate('home')
}
function favorite(id: string) {
  toggleFavorite(id)
  showServers()
}
function move(id: string, target: string) {
  if (!moveInList(id, target)) return
  showServers()
  const row = [...content.querySelectorAll<HTMLElement>('.row[data-favorite]')].find(el => el.dataset.favorite === id)
  row?.querySelector<HTMLElement>('.dragFavorite')?.focus({ preventScroll: true })
  row?.scrollIntoView({ block: 'nearest' })
}
let order: Sort = 'favorites'
let lastProbe = -Infinity
const wantsPing = () => order === 'ping' || localStorage.ping === 'true'
function latency(item: Server) {
  return { value: hasFreshServers(serverState) ? measuredPing(serverState, item) : null, summary: pingSummary(item.id) }
}
export function displayLatency(id: string) {
  const item = serverState.servers.find(s => s.id === id)
  if (item && wantsPing()) runtime?.serversUi.latency(id, latency(item))
}
export function collect(list: readonly Server[]) {
  if (!hasFreshServers(serverState) || list !== serverState.servers) return
  try {
    savePreference('population', JSON.stringify(sample(localPopulation(), list, Date.now())))
  } catch {}
  void checkSlots(list)
}
export function probe() {
  if (!wantsPing() || !canRefresh() || windowState.page !== 'servers' || !hasFreshServers(serverState) ||
      performance.now() - lastProbe < 29000) return
  lastProbe = performance.now()
  for (const server of serverState.servers) if (server.online) void measure(server.id)
}
function showServers() {
  probe()
  const { checked, previous, snapshot, issue } = serverReading(serverState)
  runtime.serversUi.show(content, {
    servers: serverState.servers,
    selected: current()?.id,
    favorites: serverState.favorites,
    order,
    ping: wantsPing(),
    checked, previous, snapshot, issue,
    loading: !serverState.offline && !serverState.lastRefresh && !serverState.servers.length,
    history: localPopulation(),
    query: serverState.serverFilter,
    slotsOnly: serverState.slotsOnly,
    favoritesOnly: serverState.favoritesOnly,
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
    setFilters(query, slots, favorites)
  },
}

export { choose, showServers }
