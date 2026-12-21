import { expect, it, vi } from 'vitest'
import { savePreference } from '../../core/storage.ts'
import {
  applyServers, moveInList, restoreFavorites, serverState, setFilters, setLatency, swapFavorites, toggleFavorite,
} from './state.ts'

vi.mock('../../core/storage.ts', () => ({ savePreference: vi.fn() }))

it('preserves favorite order across the profile, server list and a lost connection', () => {
  restoreFavorites(['server1', 'server2'])
  toggleFavorite('server3')
  expect(moveInList('server3', 'server1')).toBe(true)
  swapFavorites('server3', 'server1')
  expect(savePreference).toHaveBeenLastCalledWith('favorites', '["server1","server3","server2"]')
  expect(moveInList('missing', 'server1')).toBe(false)
  expect(savePreference).toHaveBeenCalledTimes(3)
  setFilters('Mirror', true, true)
  setLatency('server1', 42)
  expect(applyServers({ offline: true })).toBe(false)
  expect(serverState.timings).toEqual({})
  expect(serverState.measuredAt).toEqual({})
  expect(serverState.serverFilter).toBe('Mirror')
  setFilters()
  expect(serverState).toMatchObject({ serverFilter: '', slotsOnly: false, favoritesOnly: false })
  expect([...serverState.favorites]).toEqual(['server1', 'server3', 'server2'])
})
