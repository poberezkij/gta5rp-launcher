import { expect, it } from 'vitest'
import { selectPane, setCacheBytes, setHardwareGames, setPaths, setSystem, settingsState } from './state.ts'

it('a late system response cannot change game paths, the open pane or cache size', () => {
  const games = [{ edition: 'Legacy' as const }]
  setPaths({ ragePath: 'current' })
  setHardwareGames(games)
  selectPane('computer', 'GTA')
  setCacheBytes(0)
  setSystem({ games: [], ragePath: 'outdated', usage: 45 }, games)
  expect(settingsState.hardware).toMatchObject({ games, ragePath: 'current', usage: 45 })
  expect(settingsState).toMatchObject({ settingsPane: 'computer', settingsQuery: 'GTA', cacheBytes: 0 })
  selectPane('game')
  expect(settingsState.settingsQuery).toBe('')
})
