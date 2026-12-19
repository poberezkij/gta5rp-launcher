import { expect, it } from 'vitest'
import { nextLaunch, type LaunchState } from './state'

const pending: LaunchState = {
  phase: 'pending', step: 'game', label: 'Mirror', hint: '',
  action: 'Запуск · 5 с', disabled: true, multiple: false, setup: false, choosing: false,
  waiting: true, reveal: true, rageRunning: true, ping: '', server: 'Mirror',
  steps: [{ name: 'RAGE Multiplayer', tone: 'done', status: 'Запущен' }],
}

it('skips repeated probes and preserves step identity on timer updates', () => {
  const copy = structuredClone(pending)
  expect(nextLaunch(pending, copy)).toBe(pending)
  copy.action = 'Запуск · 6 с'
  const updated = nextLaunch(pending, copy)
  expect(updated.action).toBe(copy.action)
  expect(updated.steps).toBe(pending.steps)
})

it('publishes progress, cleared latency and changes to launch controls', () => {
  const changed = structuredClone(pending)
  changed.steps[0]!.status = 'Уже открыт'
  expect(nextLaunch(pending, changed)).toBe(changed)
  expect(nextLaunch({ ...pending, latency: 34 }, pending).latency).toBeUndefined()
  expect(nextLaunch(pending, { ...pending, reveal: false }).reveal).toBe(false)
  const running: LaunchState = { ...pending, phase: 'running', action: 'Игра запущена', steps: [] }
  expect(nextLaunch(pending, running)).toBe(running)
})
