import { expect, it } from 'vitest'
import { deferredReady } from '../../domain/updateHistory.ts'
import {
  updates, beginReleaseCheck, completeReleaseCheck, failReleaseCheck, applyReleaseHistory,
  beginTransfer, endTransfer, receiveProgress, setArchive, selectUpdateTab,
} from './state.ts'

it('keeps archive navigation and a held package across a failed release check', () => {
  const version = '0.9.19'
  const history = [{ tag: 'v' + version, date: '2026-01-01', body: 'Changes' }]
  const game = {
    runningEdition: 'Legacy', pendingServer: '', gameStarting: false,
    launchChecking: false, rageInstalling: false, rageRunning: false,
  }
  setArchive('2026', 3)
  selectUpdateTab('launcher')
  applyReleaseHistory(history, { available: version })
  expect(beginTransfer('install:' + version)).toBe(true)
  expect(beginReleaseCheck(true)).toBe(false)
  endTransfer({ installDeferred: version })
  expect(beginReleaseCheck(true)).toBe(true)
  expect(beginReleaseCheck(false)).toBe(false)
  expect(completeReleaseCheck()).toBe(true)
  failReleaseCheck(100, [])

  expect(updates.releases).toBe(history)
  expect(updates.releaseRetryAt).toBe(100_000)
  expect(updates.heldVersion).toBe(version)
  expect(deferredReady(updates, game)).toBe(false)
  game.runningEdition = ''
  expect(deferredReady(updates, game)).toBe(true)
  expect(beginTransfer('installAfter:' + version)).toBe(true)
  expect(updates.heldVersion).toBe('')
  expect(deferredReady(updates, game)).toBe(false)
  expect(receiveProgress({ progress: 100, phase: 'install' })).toBe(true)
  expect(beginTransfer('repair')).toBe(false)
  expect(updates.updatePhase).toBe('install')
  expect(updates.archiveYear).toBe('2026')
  expect(updates.archivePage).toBe(3)
  expect(updates.updatesTab).toBe('launcher')
})
