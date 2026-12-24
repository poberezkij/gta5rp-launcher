import { expect, it } from 'vitest'
import type { Diagnostic } from '../../bridge/ipc'
import { recommendations, startupRows, summary } from './performance'

const data: Diagnostic = {
  schema: 1, version: '0.9.25', safeMode: false,
  settings: { schema: 1, primary: 'valid', backup: 'valid' },
  clients: { legacy: 'ready', enhanced: 'missing', steam: 'ready', epic: 'missing', rockstar: 'ready', rage: 'ready', updater: 'ready' },
  network: { portal: true, ageSeconds: 2, servers: 12, lastPingMs: null },
  performance: { checkMs: 30, shellReadyMs: 5200,
    startup: { coreReadyMs: 100, windowStartMs: 4100, windowReadyMs: 5000, frontendReadyMs: 5195 } },
  update: null,
}

it('keeps waiting in the tray separate and never turns missing stages into zero', () => {
  expect(startupRows(data.performance).map(row => row.ms)).toEqual([100, 4000, 900, 195, 5])
  const partial = { ...data.performance, shellReadyMs: null,
    startup: { coreReadyMs: 100, windowStartMs: 100, windowReadyMs: null, frontendReadyMs: 300 } }
  expect(startupRows(partial).map(row => row.ms)).toEqual([100, null, null, null])
  expect(summary(partial)).toBe('Нет данных')
  expect(summary({ ...partial, resources: { status: 'unavailable' } })).toBe('Замер недоступен')
})

it('advises only on current failures and allows a single installed edition and store', () => {
  const failed = { ...data, operations: [{ at: 1, event: 'launchFailed' }] }
  expect(recommendations(failed)).toEqual([expect.stringMatching('Запуск не удался')])
  expect(recommendations({ ...failed, operations: [...failed.operations, { at: 2, event: 'launchCancelled' }] })).toEqual([])
  expect(recommendations({ ...data, clients: { ...data.clients, updater: 'missing' } }))
    .toEqual([expect.stringMatching('Восстановите клиент')])
  const operations = [...failed.operations, { at: 2, event: 'gameRunning' }]
  expect(recommendations({ ...data, operations })).toEqual([])
  const offline = { ...data, update: 'updateError', network: { ...data.network, portal: false } }
  expect(recommendations(offline)).toHaveLength(2)
  expect(recommendations({ ...offline, safeMode: true })).toEqual([])
  expect(recommendations({ ...data, clients: { ...data.clients, rage: 'missing', legacy: 'missing' } })).toHaveLength(2)
})
