import { expect, it } from 'vitest'
import type { Diagnostic } from '../../bridge/ipc'
import { recommendations, startupRows, summary } from './performance'
import { parseDiagnostic } from '../../bridge/ipc'
import { clipboardSummary } from './summary'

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

it('distinguishes old and missing server lists from a fresh response', () => {
  const withAge = (ageSeconds: number | null, servers = 12) =>
    recommendations({ ...data, network: { ...data.network, ageSeconds, servers } })
  expect(withAge(179)).toEqual([])
  expect(withAge(180)).toEqual([expect.stringMatching('устарел')])
  expect(withAge(null)).toEqual([expect.stringMatching('список серверов')])
  expect(withAge(5, 0)).toEqual([expect.stringMatching('список серверов')])
})

it('reports only a confirmed cause of launch failure until the next attempt', () => {
  for (const [event, match] of [['launchAccessDenied', 'доступ'], ['launchFileMissing', 'путь'], ['launchFileBusy', 'другой программой']] as const) {
    const report = parseDiagnostic(JSON.stringify({ ...data, operations: [{ event, at: 2 }] }))
    expect(recommendations(report)).toEqual([expect.stringMatching(match)])
    report.operations?.push({ event: 'launchRequested', at: 3 })
    expect(recommendations(report)).toEqual([])
  }
})

it('copies only the selected checks, never system details, store names, event payloads or old errors', () => {
  const full = {
    ...data, version: '0.9.26', cacheBytes: 23456789, environment: { windowsBuild: 22631 },
    operations: [{ at: 12345, event: 'launchFileMissing' }, { at: 12348, event: 'gameRunning' }],
  }
  expect(clipboardSummary(full).split('\n')).toEqual([
    '5RP Launcher 0.9.26', 'Серверы — 12', 'GTA V Legacy — Готово', 'GTA V Enhanced — Не найдено',
    'RAGE MP — Готово', 'Обновление RAGE MP — Готово', 'WebView2 — Окно создано', 'Запуск и ресурсы — Старт за 5\u00a0200 мс',
  ])
  const safe = clipboardSummary({ ...data, safeMode: true, operations: [{ at: 1, event: 'launchAccessDenied' }] })
  expect(safe).toContain('Серверы — Отключены')
  expect(safe).not.toContain('доступе')
})
