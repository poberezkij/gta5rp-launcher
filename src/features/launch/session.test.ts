import { expect, it, vi } from 'vitest'
import {
  beginLaunch, clearLaunchIssue, failLaunch, launch, receiveStatus, setGames, setRageStatus, setSetupStage,
} from './session'

it('keeps scan results through recovery and rejects a late setup stage after retry', async () => {
  const games = [{ edition: 'Legacy' }] as const
  setGames(games)
  setRageStatus(false, true)
  const lost = vi.fn()
  await beginLaunch({ id: 'server26', name: 'Mirror' }, 'Legacy', async () => {
    expect(launch.pendingServer).toBe('Mirror')
    expect(setSetupStage('download')).toBe(true)
    failLaunch('Ошибка запуска')
  }, lost)
  expect(launch).toMatchObject({
    games, scanned: true, rageRepair: true, pendingServer: '', launchChecking: false, rageSetupStage: '',
    issue: { message: 'Ошибка запуска', source: 'launch' },
  })
  expect(setSetupStage('confirm')).toBe(false)
  clearLaunchIssue()
  expect(launch.issue).toBeNull()

  setRageStatus(true)
  await beginLaunch({ id: 'server26', name: 'Mirror' }, 'Legacy', async () => {
    receiveStatus({ game: 'Legacy' })
  }, lost)
  expect(setSetupStage('download')).toBe(false)
  expect(launch).toMatchObject({ runningEdition: 'Legacy', rageRepair: false, pendingServer: '', rageSetupStage: '' })
  expect(lost).not.toHaveBeenCalled()
})
