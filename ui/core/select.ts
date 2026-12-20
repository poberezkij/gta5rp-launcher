import { state } from './state.ts'
import { preference, savePreference } from './storage.ts'

import { isEdition, type Edition } from '../domain/gameStatus.ts'
import { resolveServer, gameForServer } from '../domain/launch.ts'

const current = () => resolveServer(state.servers, preference('server'))
function editionKey() {
  // A temporarily missing server still owns its per-server edition.
  const id = preference('server') || current()?.id
  return id && /^server\d+$/.test(id) ? 'gameFor.' + id : null
}
export function rememberEdition(value: Edition) {
  const key = editionKey()
  savePreference(key || 'edition', value)
}
export function preferredEdition(): Edition | '' {
  const key = editionKey()
  const value = (key && preference(key)) || preference('edition')
  return isEdition(value) ? value : ''
}
function selectedGame() {
  return gameForServer(state.games, preferredEdition())
}
export { current, selectedGame }
