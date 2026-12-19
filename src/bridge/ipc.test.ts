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
