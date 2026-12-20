import { expect, it } from 'vitest'
import { gameReport, type GameReport } from './game'

function report(): GameReport {
  return {
    selected: 'Legacy', repair: false,
    running: { steam: false, egs: false, rgl: true },
    diagnostics: {
      games: [{ edition: 'Enhanced', store: 'Unknown', status: 'missing' },
        { edition: 'Legacy', store: 'Steam', status: 'ready' }],
      stores: [{ name: 'Rockstar', status: 'ready' }, { name: 'Epic', status: 'missing' },
        { name: 'Steam', status: 'ready' }],
      rage: 'ready', updater: 'ready',
    },
  }
}

it('does not present optional games and stores as launch errors or infer a login', () => {
  const result = gameReport(report())
  expect(result.attention).toBe(false)
  expect(result.checks[0]).toMatchObject({ target: 'pickGame:Enhanced', ok: undefined })
  expect(result.clients[1]?.ok).toBeUndefined()
  expect(result.clients[2]?.detail).toContain('Не запущен')
  expect(result.clients[0]?.detail).toContain('Запущен')
  expect(result.text).toContain('Проверьте вход')
})

it('preserves a missing preferred edition and explains recovery for a rejected updater', () => {
  const input = report()
  input.selected = 'Enhanced'
  const missing = gameReport(input)
  expect(missing.checks[0]?.ok).toBe(false)
  expect(missing.text).toContain('Enhanced')
  input.selected = 'Legacy'
  input.diagnostics.updater = 'incomplete'
  input.repair = true
  const damaged = gameReport(input)
  expect(damaged.text).toContain('Восстановить')
  expect(damaged.checks.find(row => row.name === 'RAGE MP')?.target).toBe('pickRage')
  expect(damaged.checks.find(row => row.name === 'updater.exe')?.ok).toBe(false)
})

it('notes an unavailable required store and handles unavailable process information', () => {
  const input = report()
  input.running = undefined
  input.diagnostics.stores = input.diagnostics.stores.map(store =>
    store.name === 'Steam' ? { ...store, status: 'unknown' } : store)
  const result = gameReport(input)
  expect(result.attention).toBe(true)
  expect(result.text).toContain('Steam')
  expect(result.clients[0]?.detail).toContain('Запуск не проверен')
})
