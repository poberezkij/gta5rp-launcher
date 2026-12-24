import { expect, it, vi } from 'vitest'
import { desktop, parseDiagnostic } from './ipc'

it('allows old reports but rejects invalid resource readings, stages and private fields', () => {
  const performance = { shellReadyMs: 880, checkMs: 25 }
  const report = {
    schema: 1, version: '0.9.24', safeMode: false, performance,
    settings: { schema: 1, primary: 'valid', backup: 'missing' },
    network: { portal: null, ageSeconds: null, servers: null, lastPingMs: null },
    clients: { legacy: 'ready', enhanced: 'missing', rage: 'ready', updater: 'ready',
      steam: 'ready', epic: 'unknown', rockstar: 'ready' }, update: null,
  }
  const resources = { status: 'measured', processes: 4, privateMiB: 128, cpuPercent: 0.3, intervalMs: 501 }
  const startup = { coreReadyMs: 95, windowStartMs: 95, windowReadyMs: 300, frontendReadyMs: 870 }
  const parse = (extra: object) => parseDiagnostic(JSON.stringify({ ...report, performance: { ...performance, ...extra } }))
  expect(parse({})).toEqual(report)
  expect(parse({ resources, startup }).performance).toEqual({ ...performance, startup, resources })
  for (const bad of [{ processes: 1 }, { privateMiB: -1 }, { cpuPercent: 101 }, { intervalMs: 0 }, { pid: 3 }])
    expect(() => parse({ resources: { ...resources, ...bad } })).toThrow()
  for (const bad of [{ coreReadyMs: -1 }, { frontendReadyMs: 900 }, { windowStartMs: 77 }, { path: 'private' }])
    expect(() => parse({ startup: { ...startup, ...bad } })).toThrow()
  expect(() => parseDiagnostic(JSON.stringify({ ...report, token: 'private' }))).toThrow()
})

it('rejects unexpected native replies and invalid event envelopes', async () => {
  const invoke = vi.fn().mockResolvedValueOnce({ schema: 2, revision: 1, values: {} })
    .mockResolvedValueOnce({ schema: 1, revision: 1, values: { server: 42 } })
    .mockResolvedValueOnce([{ time: 20, players: -1 }]).mockResolvedValueOnce('true')
  const ipc = desktop({ core: { invoke }, event: { async listen(_, cb) {
    cb({ payload: null })
    cb({ payload: [] })
    cb({ payload: { list: [null] } })
    cb({ payload: { games: [{ edition: 42 }] } })
    cb({ payload: { progress: -1 } })
    cb({ payload: { progress: 101 } })
    cb({ payload: { releaseCheckDue: 'true' } })
    cb({ payload: { articleId: 'item', lines: [null] } })
    cb({ payload: { project: [{ title: 'Title' }] } })
    cb({ payload: { patches: [{ id: '1', title: 'Title', date: 'today', lines: 7 }] } })
    cb({ payload: { game: 'Legacy' } })
    return () => {}
  } } })
  await expect(ipc.read()).rejects.toThrow()
  await expect(ipc.read()).rejects.toThrow()
  await expect(ipc.invoke('population', { server: 'server26', range: '24h' })).rejects.toThrow()
  await expect(ipc.invoke('agreement', { action: 'status' })).rejects.toThrow()
  const receive = vi.fn()
  await ipc.listen(receive)
  expect(receive).toHaveBeenCalledExactlyOnceWith({ game: 'Legacy' })
})

it('reports invalid release metadata and still accepts the next valid history', async () => {
  const valid = { tag: 'v0.8.93', date: '2026-12-19', body: 'Notes' }
  const receive = vi.fn()
  const ipc = desktop({ core: { invoke: vi.fn() }, event: { async listen(_, cb) {
    cb({ payload: { history: [{ ...valid, date: null }] } })
    cb({ payload: { history: [valid] } })
    return () => {}
  } } })
  await ipc.listen(receive)
  expect(receive.mock.calls).toEqual([[{ releaseError: true }], [{ history: [valid] }]])
})

it('validates native server, game and download events without dropping nullable Rust fields', async () => {
  const receive = vi.fn()
  const row = { id: 'server26', name: 'Mirror', players: 3983, max: 3500 }
  const valid = [
    { list: [{ ...row, online: true, icon: null }], news: [] },
    { offline: true, snapshot: { time: 1000, rows: [row] } },
    { game: '', pending: null, waitId: null, paths: { ragePath: null } },
    { ping: row.id, ms: null }, { integrity: null },
    { history: [], available: null, updateSize: null }, { releaseCheckDue: true }, { cacheSize: null },
  ]
  const invalid = [
    { list: [{ ...row, online: 1 }] }, { list: [{ ...row, online: true, max: -1 }] },
    { snapshot: { time: 1000, rows: [null] } }, { games: [{ edition: 'Unknown' }] },
    { game: 'Legacy', pending: 'Mirror' }, { ms: -1 }, { progress: 10, total: '100' },
    { progress: 50, speed: Infinity }, { integrity: false }, { paths: [] },
  ]
  const ipc = desktop({ core: { invoke: vi.fn() }, event: { async listen(_, cb) {
    for (const payload of [...invalid, ...valid]) cb({ payload })
    return () => {}
  } } })
  await ipc.listen(receive)
  expect(receive.mock.calls).toEqual(valid.map(event => [event]))
})

it('validates each diagnostic result and surfaces a safe retry for corrupted reports', async () => {
  const games = [{ edition: 'Legacy', store: 'Steam', status: 'ready' },
    { edition: 'Enhanced', store: 'Unknown', status: 'missing' }]
  const stores = ['Steam', 'Epic', 'Rockstar'].map(name => ({ name, status: 'unknown' }))
  const report = { games, stores, rage: 'ready', updater: 'incomplete' }
  const base = { pathRequest: '123', checkedPaths: true, games: [] }
  const invalid = [{ games: games.slice(1) }, { games: [games[0], games[0]] },
    { stores: [stores[0], stores[0], stores[2]] }, { rage: false }, { updater: 'verified' },
    { games: [{ ...games[0], store: 'Unsupported' }, games[1]] }]
  const receive = vi.fn()
  const valid = { ...base, gameDiagnostics: report }
  const ipc = desktop({ core: { invoke: vi.fn() }, event: { async listen(_, cb) {
    for (const change of invalid) cb({ payload: { ...base, gameDiagnostics: { ...report, ...change } } })
    cb({ payload: valid })
    cb({ payload: base })
    return () => {}
  } } })
  await ipc.listen(receive)
  expect(receive.mock.calls).toEqual([
    ...invalid.map(() => [{ error: 'invalid', command: 'checkPaths:123' }]), [valid], [base],
  ])
})
