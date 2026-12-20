import { post } from './bridge.js'
import { state } from './state.js'
import { allowBackgroundRefresh, sharedProbe } from '../domain/probes.ts'

// The selected server and the list can request the same sample in the same frame.
const request = sharedProbe(id => post('ping:' + id))
export function canRefresh() {
  return allowBackgroundRefresh(state, !!document.hidden, !state.runningEdition || document.hasFocus())
}
export function measure(id) {
  if (state.offline || !canRefresh()) return Promise.resolve()
  return request(id)
}
