import { expect, it, vi } from 'vitest'
import {
  beginLaunch, clearLaunchRetry, failLaunch, launch, receiveStatus, setGames, setRageStatus, setSetupStage,
} from './session'

it('keeps scan results through recovery and rejects a late setup stage after retry', async () => {
  const games = [{ edition: 'Legacy' }] as const
  setGames(games)
  setRageStatus(false, true)
  const lost = vi.fn()
  await beginLaunch('Mirror', async () => {
    expect(launch.pendingServer).toBe('Mirror')
    expect(setSetupStage('download')).toBe(true)
    failLaunch()
  }, lost)
  expect(launch).toMatchObject({
    games, scanned: true, rageRepair: true, pendingServer: '', launchChecking: false, rageSetupStage: '', retry: true,
  })
  expect(setSetupStage('confirm')).toBe(false)
  clearLaunchRetry()
  expect(launch.retry).toBe(false)

  setRageStatus(true)
  await beginLaunch('Mirror', async () => {
    receiveStatus({ game: 'Legacy' })
  }, lost)
  expect(setSetupStage('download')).toBe(false)
  expect(launch).toMatchObject({ runningEdition: 'Legacy', rageRepair: false, pendingServer: '', rageSetupStage: '' })
  expect(lost).not.toHaveBeenCalled()
})
