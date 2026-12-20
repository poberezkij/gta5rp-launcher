import { expect, it } from 'vitest'
import { nextLaunch, type LaunchState } from './state'

const pending: LaunchState = {
  phase: 'pending', label: 'Mirror', hint: '',
  action: 'Запуск игры…', disabled: true, multiple: false, setup: false, choosing: false,
  waiting: true, ping: '',
}

it('skips repeated probes without changing the launch bar', () => {
  expect(nextLaunch(pending, { ...pending })).toBe(pending)
})

it('publishes cleared fields and changes to launch controls', () => {
  expect(nextLaunch({ ...pending, latency: 34 }, pending).latency).toBeUndefined()
  expect(nextLaunch({ ...pending, edition: 'Legacy' }, pending).edition).toBeUndefined()
  expect(nextLaunch(pending, { ...pending, waiting: false }).waiting).toBe(false)
  const running: LaunchState = { ...pending, phase: 'running', action: 'Игра запущена', waiting: false }
  expect(nextLaunch(pending, running)).toBe(running)
})
