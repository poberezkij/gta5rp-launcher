import { state } from './state.js'
import { preference, savePreference } from './storage.js'

import { resolveServer, gameForServer } from '../domain/launch.js'

const current = () => resolveServer(state.servers, preference('server'))
function editionKey() {
  // A temporarily missing server still owns its per-server edition.
  const id = preference('server') || current()?.id
  return /^server\d+$/.test(id) ? 'gameFor.' + id : null
}
export function rememberEdition(value) {
  const key = editionKey()
  savePreference(key || 'edition', value)
}
export function preferredEdition() {
  const key = editionKey()
  const value = (key && preference(key)) || preference('edition')
  return value === 'Legacy' || value === 'Enhanced' ? value : ''
}
function selectedGame() {
  return gameForServer(state.games, preferredEdition())
}
export { current, selectedGame }
