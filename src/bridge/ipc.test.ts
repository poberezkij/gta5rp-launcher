import { expect, it, vi } from 'vitest'
import { desktop } from './ipc'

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
