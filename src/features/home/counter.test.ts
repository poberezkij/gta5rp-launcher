import { afterEach, expect, it, vi } from 'vitest'
import { paintCount } from './counter'

function fixture() {
  const request = vi.fn<(frame: FrameRequestCallback) => number>().mockReturnValue(1)
  const cancel = vi.fn()
  const doc = { hidden: false, body: { matches: () => false } }
  vi.stubGlobal('document', doc)
  vi.stubGlobal('requestAnimationFrame', request)
  vi.stubGlobal('cancelAnimationFrame', cancel)
  const nodes = Array.from({ length: 9 }, () => ({
    dataset: { count: '1' }, textContent: '1', isConnected: true,
  } as unknown as HTMLElement))
  return { request, cancel, nodes, doc }
}

afterEach(() => vi.unstubAllGlobals())

it('batches all nine counters and finishes on the first hidden frame', () => {
  const { request, nodes, doc } = fixture()
  nodes.forEach((node, i) => paintCount(node, i + 2, ''))
  expect(request).toHaveBeenCalledOnce()
  doc.hidden = true
  const render = request.mock.calls[0]?.[0]
  if (!render) throw Error('Expected a pending frame')
  render(performance.now())
  expect(nodes.map(n => n.textContent)).toEqual(nodes.map((_, i) => String(i + 2)))
  expect(request).toHaveBeenCalledOnce()
})

it('unmounting the last counter cancels the shared frame', () => {
  const { request, cancel, nodes } = fixture()
  const stop = nodes.map(node => paintCount(node, 10, ''))
  stop[0]?.()
  expect(cancel).not.toHaveBeenCalled()
  for (const detach of stop.slice(1)) detach?.()
  expect(cancel).toHaveBeenCalledOnce()
  expect(request).toHaveBeenCalledOnce()
})
