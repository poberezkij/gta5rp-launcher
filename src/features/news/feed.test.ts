import { expect, it, vi } from 'vitest'
import { state } from '../../../ui/core/state.ts'
import { bannerVideo, feedKey, invalidateArticles, storeStory, story } from '../../../ui/screens/newsFeed.ts'
import { desktop } from '../../bridge/ipc'
import type { Article } from './model'
import { articlePictures, pictureSources } from '../../../ui/domain/feed.ts'

it('keeps the first clip on the banner and restores all clips and long text for the reader', () => {
  const id = 'article9010'
  const snapshot = { ...state }
  const lines = Array.from({ length: 450 }, (_, i) => String(i))
  const moreVideos = ['123456789_-', 'ABCDEFGHIJK']
  try {
    state.excerpts = {}
    storeStory(id, '0gOSGfqpLfU', true, lines, { moreVideos, truncated: true })
    expect(bannerVideo(id)).toBe('0gOSGfqpLfU')
    expect(story(id)).toMatchObject({ cached: true, lines, moreVideos, truncated: true })
    storeStory(id, null, false, [])
    expect(story(id).moreVideos).toEqual(moreVideos)
    storeStory(id, null, false, ['Новый материал'])
    expect(story(id).moreVideos).toBeUndefined()
    expect(story(id).truncated).toBeUndefined()
    expect(bannerVideo(id)).toBeUndefined()
  } finally {
    invalidateArticles()
    Object.assign(state, snapshot)
  }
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
  const snapshot = { ...state }
  const receive = (projectNews: Article[]) => {
    invalidateArticles(projectNews)
    Object.assign(state, { projectNews })
    return feedKey()
  }
  const first = { id: 'article1', title: 'Длинное название'.repeat(100), date: '2026-01-08' }
  const second = { id: 'article2', title: 'Зима', date: first.date }
  try {
    const key = receive([first, second])
    expect(key.length).toBeLessThan(80)
    expect(receive([{ ...first }, { ...second }])).toBe(key)
    expect(receive([{ title: first.title, id: first.id, date: first.date }, second])).toBe(key)
    const reordered = receive([second, first])
    expect(reordered).not.toBe(key)
    const edited = receive([second, { ...first, title: 'Новый заголовок' }])
    expect(edited).not.toBe(reordered)
    state.newsIssue = 'network'
    expect(feedKey()).not.toBe(edited)
    state.newsIssue = ''
    state.cacheNews = first.date
    expect(feedKey()).not.toBe(edited)
  } finally {
    Object.assign(state, snapshot)
  }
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
  const snapshot = { ...state }
  const first = { id: 'article1', title: 'Зима', date: '2026-01-08' }
  const second = { ...first, id: 'article2' }
  try {
    for (const change of [{ image: 'small' }, { large: 'wide' }, { video: 'testvideo01' }, { date: '2026-02-01' }]) {
      Object.assign(state, {
        projectNews: [first, second],
        expanded: new Map([['article1', true], ['article2', true], ['v0.9.4', false]]),
        excerpts: { article1: ['Old'], article2: ['Valid'], blog: ['Blog'] },
      })
      invalidateArticles([second, { ...first, ...change }])
      expect(state.excerpts).toEqual({ article2: ['Valid'], blog: ['Blog'] })
      expect([...state.expanded.keys()]).toEqual(['article2', 'v0.9.4'])
      invalidateArticles([first])
      expect(state.excerpts).toEqual({ blog: ['Blog'] })
      expect([...state.expanded.keys()]).toEqual(['v0.9.4'])
    }
  } finally {
    Object.assign(state, snapshot)
  }
})
