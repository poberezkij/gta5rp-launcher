import { post } from '../../bridge/commands.ts'
import { windowState } from '../../core/windowState.ts'
import { serverState } from './state.ts'
import { launch } from '../launch/session.ts'
import { allowBackgroundRefresh, sharedProbe } from '../../domain/probes.ts'
import { hasFreshServers } from '../../domain/serverFreshness.ts'

// The selected server and the list can request the same sample in the same frame.
const request = sharedProbe(async id => {
  if (canRefresh() && hasFreshServers(serverState) && serverState.servers.some(row => row.id === id && row.online))
    await post('ping:' + id)
})
export function canRefresh() {
  return allowBackgroundRefresh(launch, !!document.hidden, !launch.runningEdition || document.hasFocus(), windowState.inTray)
}
export function measure(id: string) {
  if (!hasFreshServers(serverState) || !canRefresh()) return Promise.resolve()
  return request(id)
}
