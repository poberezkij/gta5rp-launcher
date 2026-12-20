import { post } from './bridge.js'
import { state } from './state.js'
import { sharedProbe } from '../domain/probes.ts'

// The selected server and the list can request the same sample in the same frame.
const request = sharedProbe(id => post('ping:' + id))
export function measure(id) {
  if (state.inTray || state.offline) return Promise.resolve()
  return request(id)
}
