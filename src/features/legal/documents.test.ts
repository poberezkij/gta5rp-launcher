import { afterEach, expect, it, vi } from 'vitest'
import { readDocument } from './documents'

afterEach(() => { vi.unstubAllGlobals() })

it('rejects a missing, blank or HTML fallback document and allows retries', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(new Response('', { status: 404 }))
    .mockResolvedValueOnce(new Response('  \r\n  '))
    .mockResolvedValueOnce(new Response('<!doctype html><html></html>'))
    .mockResolvedValueOnce(new Response('Текст\r\nсоглашения'))
  vi.stubGlobal('fetch', request)
  const { signal } = new AbortController()
  for (let n = 0; n < 3; n++) await expect(readDocument('terms', signal)).rejects.toThrow()
  expect(await readDocument('terms', signal)).toBe('Текст\nсоглашения')
  expect(request).toHaveBeenLastCalledWith('legal/terms.txt', { signal })
})
