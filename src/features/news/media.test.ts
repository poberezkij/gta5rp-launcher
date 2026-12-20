import { afterEach, expect, it, vi } from 'vitest'
import { loadArtwork, loadCover } from './media'

const large = 'https://storage.gta5rp.com/images/news/story.png'
const article = { id: 'a', title: 'Публикация', date: '2026-12-19', large }
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

function picture() {
  const values = {
    src: '', naturalWidth: 1280, naturalHeight: 720, isConnected: true,
    onload: null as (() => void) | null, onerror: null as (() => void) | null,
    classList: { contains: () => false, toggle: vi.fn(), add: vi.fn() },
    style: { removeProperty: vi.fn() }, decode: vi.fn(async () => {}),
  }
  return { values, img: values as unknown as HTMLImageElement }
}

afterEach(() => { vi.unstubAllGlobals() })

it('keeps the preview until a full image decodes and ignores stale completions', async () => {
  const { img, values } = picture()
  const stop = loadCover(img, article)
  values.onload!()
  expect(values.classList.add).not.toHaveBeenCalled()
  stop()
  await tick()
  expect(values.classList.add).not.toHaveBeenCalled()
  expect(values.onerror).toBeNull()
})

it('shares a pending poster and stops retries once all consumers have left', async () => {
  const decodes = vi.fn(async () => { throw Error('unavailable') })
  vi.stubGlobal('Image', class { decode = decodes })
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
