import { afterEach, expect, it, vi } from 'vitest'
import { newsFeed, setExcerpt, setExpanded, setNews, setPatches } from './state.ts'
import { bannerVideo, feedKey, invalidateArticles, receiveProject, storeStory, story } from './requests.ts'
import { desktop } from '../../bridge/ipc'
import type { Article } from './model'
import { articlePictures, pictureSources } from '../../domain/feed.ts'

const initial = structuredClone(newsFeed)
afterEach(() => {
  invalidateArticles()
  Object.assign(newsFeed, structuredClone(initial))
})

it('keeps the first clip on the banner and restores all clips and long text for the reader', () => {
  const id = 'article9010'
  const lines = Array.from({ length: 450 }, (_, i) => String(i))
  const moreVideos = ['123456789_-', 'ABCDEFGHIJK']
  storeStory(id, '0gOSGfqpLfU', true, lines, { moreVideos, truncated: true })
  expect(bannerVideo(id)).toBe('0gOSGfqpLfU')
  expect(story(id)).toMatchObject({ cached: true, lines, moreVideos, truncated: true })
  storeStory(id, null, false, [])
  expect(story(id).moreVideos).toEqual(moreVideos)
  storeStory(id, null, false, ['Новый материал'])
  expect(story(id).moreVideos).toBeUndefined()
  expect(story(id).truncated).toBeUndefined()
  expect(bannerVideo(id)).toBeUndefined()
})

it('accepts a bounded video list over IPC and rejects URLs or malformed IDs', async () => {
  const valid = { articleId: 'article3', lines: [], video: '0gOSGfqpLfU', moreVideos: ['123456789_-'], truncated: true }
  const receive = vi.fn()
  const ipc = desktop({ core: { invoke: vi.fn() }, event: { async listen(_, cb) {
    cb({ payload: { ...valid, moreVideos: ['https://example.com'] } })
    cb({ payload: { ...valid, moreVideos: Array(32).fill(valid.video) } })
    cb({ payload: { ...valid, video: 'invalid' } })
    cb({ payload: { ...valid, truncated: 'yes' } })
    cb({ payload: valid })
    return () => {}
  } } })
  await ipc.listen(receive)
  expect(receive).toHaveBeenCalledExactlyOnceWith(valid)
})

it('preserves the mounted feed on equivalent snapshots and invalidates on reordering, edits and failures', () => {
  const receive = (projectNews: Article[]) => {
    receiveProject(projectNews)
    return feedKey()
  }
  const first = { id: 'article1', title: 'Длинное название'.repeat(100), date: '2026-01-08' }
  const second = { id: 'article2', title: 'Зима', date: first.date }
  const key = receive([first, second])
  expect(key.length).toBeLessThan(80)
  expect(receive([{ ...first }, { ...second }])).toBe(key)
  expect(receive([{ title: first.title, id: first.id, date: first.date }, second])).toBe(key)
  const reordered = receive([second, first])
  expect(reordered).not.toBe(key)
  const rows = [second, { ...first, title: 'Новый заголовок' }]
  const edited = receive(rows)
  expect(edited).not.toBe(reordered)
  receiveProject([], 'network')
  expect(newsFeed.projectNews).toBe(rows)
  expect(feedKey()).not.toBe(edited)
  receiveProject(rows, '', first.date)
  expect(feedKey()).not.toBe(edited)
})

it('accepts native null media fields without creating a broken cache request', () => {
  const row: Article = { id: 'article1', title: 'Новость', date: '2026-01-08', image: null, large: null, video: null }
  const cache = (url: string) => 'cached:' + url
  expect(pictureSources(row, false, cache)).toEqual([])
  const image = 'https://storage.gta5rp.com/images/news/cover.jpg'
  expect(articlePictures({ ...row, image })).toEqual([image])
  expect(pictureSources({ ...row, large: image }, true, cache)).toEqual([cache(image), image])
})

it('drops obsolete reader data and expanded rows only for changed and removed articles', () => {
  const first = { id: 'article1', title: 'Зима', date: '2026-01-08' }
  const second = { ...first, id: 'article2' }
  receiveProject([first, second])
  setExcerpt('blog', ['Blog'])
  setExpanded('v0.9.4', false)
  for (const change of [{ image: 'small' }, { large: 'wide' }, { video: 'testvideo01' }, { date: '2026-02-01' }]) {
    setExpanded(first.id, true)
    setExpanded(second.id, true)
    setExcerpt(first.id, ['Old'])
    setExcerpt(second.id, ['Valid'])
    invalidateArticles([second, { ...first, ...change }])
    expect(newsFeed.excerpts).toEqual({ article2: ['Valid'], blog: ['Blog'] })
    expect([...newsFeed.expanded.keys()]).toEqual(['v0.9.4', 'article2'])
    invalidateArticles([first])
    expect(newsFeed.excerpts).toEqual({ blog: ['Blog'] })
    expect([...newsFeed.expanded.keys()]).toEqual(['v0.9.4'])
  }
})

it('keeps the active feed and archive independent of fallback news from server polls', () => {
  const row = { id: 'article1', title: 'Зима', date: '2026-01-08' }
  receiveProject([row])
  setPatches([{ ...row, id: 'p-11', lines: ['Патч'] }])
  setExpanded('p-11', true)
  const key = feedKey()
  setNews([{ ...row, title: 'Старая копия' }])
  expect(feedKey()).toBe(key)
  expect(newsFeed.projectNews?.[0]).toBe(row)
  expect(newsFeed.excerpts['p-11']).toEqual(['Патч'])
  expect(newsFeed.expanded.get('p-11')).toBe(true)
})

it('keeps a story across an equivalent source switch and evicts it only on an accepted edit', () => {
  const row = { id: 'article1', title: 'Зима', date: '2026-01-08' }
  setNews([row])
  const key = feedKey()
  storeStory(row.id, '123456789ab', false, ['Текст'])
  setExpanded(row.id, true)
  receiveProject([{ ...row }])
  expect(feedKey()).toBe(key)
  receiveProject([{ ...row, title: 'Старая копия' }], 'network', '2026-01-01')
  expect(story(row.id)).toMatchObject({ lines: ['Текст'], video: '123456789ab' })
  expect(newsFeed.expanded.get(row.id)).toBe(true)
  receiveProject([{ ...row, title: 'Изменено' }])
  expect(story(row.id)).toMatchObject({ lines: undefined, video: undefined })
  expect(newsFeed.expanded.has(row.id)).toBe(false)
})
