import { state } from './state.js'

const current = () =>
  state.servers.find((s) => s.id === localStorage.server) ||
  state.servers.find((s) => s.name === 'Mirror') ||
  state.servers[0]
function selectedGame() {
  return (
    state.games.find((g) => g.edition === localStorage.edition) ||
    state.games.find((g) => g.active) ||
    state.games[0]
  )
}
function direct() {
  return localStorage.launchMode !== 'official'
}

export { current, direct, selectedGame }
