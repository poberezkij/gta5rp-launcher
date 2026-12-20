import { post } from '../bridge/commands.ts'
import { state } from './state.ts'
import { allowBackgroundRefresh, sharedProbe } from '../domain/probes.ts'
import { hasFreshServers } from '../domain/serverFreshness.ts'

// The selected server and the list can request the same sample in the same frame.
const request = sharedProbe(async id => {
  if (canRefresh() && hasFreshServers(state) && state.servers.some(row => row.id === id && row.online))
    await post('ping:' + id)
})
export function canRefresh() {
  return allowBackgroundRefresh(state, !!document.hidden, !state.runningEdition || document.hasFocus())
}
export function measure(id: string) {
  if (!hasFreshServers(state) || !canRefresh()) return Promise.resolve()
  return request(id)
}
