import { afterEach, expect, it, vi } from 'vitest'
import { loadArtwork, loadCover } from './media'
import { loadThumbnail } from './thumbnail'

const large = 'https://storage.gta5rp.com/images/news/story.png'
const article = { id: 'a', title: 'Публикация', date: '2026-12-19', large }
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

function picture() {
  const values = {
    src: '', removeAttribute: vi.fn(), naturalWidth: 1280, naturalHeight: 720, isConnected: true,
    onload: null as (() => void) | null, onerror: null as (() => void) | null,
    classList: { contains: () => false, toggle: vi.fn(), add: vi.fn() },
    style: { removeProperty: vi.fn() }, decode: vi.fn(async () => {}),
  }
  return { values, img: values as unknown as HTMLImageElement }
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

it('keeps the preview until a full image decodes and ignores stale completions', async () => {
  const { img, values } = picture()
  const stop = loadCover(img, article)
  values.onload!()
  expect(values.classList.add).not.toHaveBeenCalled()
  stop()
  await tick()
  expect(values.classList.add).not.toHaveBeenCalled()
  expect(values.onerror).toBeNull()
  expect(values.removeAttribute).toHaveBeenCalledWith('src')
})

it('shares a pending poster and stops retries once all consumers have left', async () => {
  const decodes = vi.fn(async () => { throw Error('unavailable') })
  vi.stubGlobal('Image', class { decode = decodes; removeAttribute = vi.fn() })
  const a = loadArtwork(picture().img, article, 'testvideo01', false)
  const b = loadArtwork(picture().img, article, 'testvideo01', true)
  a()
  b()
  await tick()
  expect(decodes).toHaveBeenCalledTimes(1)
})

it('does not replace a retrying direct cover with a small poster on a cache miss', async () => {
  vi.stubGlobal('Image', class {
    naturalWidth = 480
    naturalHeight = 360
    async decode() {}
  })
  const { values, img } = picture()
  const stop = loadArtwork(img, article, 'testvideo02', true)
  await tick()
  expect(values.src).toContain('covers.localhost')
  values.onerror!()
  expect(values.src).toBe(large)
  values.onload!()
  await tick()
  expect(values.src).toBe(large)
  expect(values.classList.add).toHaveBeenCalledWith('loaded')
  stop()
})

it('cancels the shared poster only for its last consumer and isolates a rapid reopen', async () => {
  const finishes: Array<() => void> = []
  const remove = vi.fn()
  vi.stubGlobal('Image', class {
    naturalWidth = 1280
    naturalHeight = 720
    removeAttribute = remove
    decode() { return new Promise<void>(resolve => finishes.push(resolve)) }
  })
  const open = () => loadArtwork(picture().img, article, 'testvideo03', true)
  const a = open(), b = open()
  a()
  expect(remove).not.toHaveBeenCalled()
  b()
  expect(remove).toHaveBeenCalledWith('src')
  const c = open()
  finishes[0]!()
  await tick()
  const d = open()
  expect(finishes).toHaveLength(2)
  finishes[1]!()
  await tick()
  c()
  d()
  expect(remove).toHaveBeenCalledOnce()
})

it('defers distant thumbnails, shares the list observer and ignores detached slots', () => {
  const list = {}
  const slot = () => ({ closest: () => list })
  const visible = slot(), detached = slot()
  const a = picture(), b = picture()
  Object.assign(a.values, { parentElement: visible })
  Object.assign(b.values, { parentElement: detached })
  let intersect: (entries: { target: object; isIntersecting: boolean }[]) => void = () => {}
  const disconnect = vi.fn()
  vi.stubGlobal('IntersectionObserver', class {
    constructor(receive: typeof intersect) { intersect = receive }
    observe = vi.fn()
    unobserve = vi.fn()
    disconnect = disconnect
  })
  const first = loadThumbnail(a.img, article), second = loadThumbnail(b.img, article)
  expect(a.values.src).toBe('')
  second()
  intersect([{ target: visible, isIntersecting: true }, { target: detached, isIntersecting: true }])
  expect(a.values.src).toContain('covers.localhost')
  expect(b.values.src).toBe('')
  expect(disconnect).not.toHaveBeenCalled()
  first()
  expect(disconnect).toHaveBeenCalledOnce()
  expect(a.values.removeAttribute).toHaveBeenCalledWith('src')
})

function scrollSlot() {
  vi.useFakeTimers()
  const slot = { closest: () => ({}) }
  const { values, img } = picture()
  Object.assign(values, { parentElement: slot })
  let move: (visible: boolean) => void = () => {}
  const disconnect = vi.fn()
  vi.stubGlobal('IntersectionObserver', class {
    constructor(receive: (entries: { target: object; isIntersecting: boolean }[]) => void) {
      move = isIntersecting => receive([{ target: slot, isIntersecting }])
    }
    observe = vi.fn()
    unobserve = vi.fn()
    disconnect = disconnect
  })
  const close = loadThumbnail(img, { ...article, image: large + '?small' })
  move(true)
  return { values, close, move, disconnect }
}

it('reclaims distant large thumbnails and resumes at the last successful source without repeating failed URLs', () => {
  const { values, close, move, disconnect } = scrollSlot()
  values.onerror!()
  values.onerror!()
  const cached = values.src
  expect(cached).toContain('covers.localhost')
  expect(cached).not.toContain('small')
  move(false)
  values.onload!()
  vi.advanceTimersByTime(1000)
  move(true)
  vi.advanceTimersByTime(1500)
  expect(values.removeAttribute).not.toHaveBeenCalled()
  move(false)
  vi.advanceTimersByTime(1500)
  expect(values.removeAttribute).toHaveBeenCalledWith('src')
  expect(values.onload).toBeNull()
  values.src = ''
  move(true)
  expect(values.src).toBe(cached)
  values.onload!()
  move(false)
  close()
  expect(disconnect).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
  move(true)
  expect(values.onload).toBeNull()
})

it('keeps small and direct-network thumbnails resident while scrolling', () => {
  for (const direct of [false, true]) {
    const { values, close, move, disconnect } = scrollSlot()
    if (direct) values.onerror!()
    else values.naturalWidth = 128
    values.onload!()
    expect(disconnect).toHaveBeenCalledOnce()
    move(false)
    vi.advanceTimersByTime(2000)
    expect(values.removeAttribute).not.toHaveBeenCalled()
    close()
    expect(values.removeAttribute).toHaveBeenCalledWith('src')
  }
})
