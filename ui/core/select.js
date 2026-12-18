import { state } from './state.js'

import { resolveServer, gameForServer } from '../domain/launch.js'

const current = () => resolveServer(state.servers, localStorage.server)
function editionKey() {
  const id = current()?.id
  return /^server\d+$/.test(id) ? 'gameFor.' + id : null
}
export function rememberEdition(value) {
  const key = editionKey()
  if (key) localStorage.setItem(key, value)
}
function selectedGame() {
  const key = editionKey()
  return gameForServer(state.games, key && localStorage.getItem(key), localStorage.edition)
}
function direct() {
  return localStorage.launchMode !== 'official'
}

export { current, direct, selectedGame }
