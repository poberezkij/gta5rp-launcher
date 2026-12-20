import { expect, it } from 'vitest'
import { state } from '../../../ui/core/state.ts'
import { feedKey, invalidateArticles } from '../../../ui/screens/newsFeed.ts'
import type { Article } from './model'
import { articlePictures, pictureSources } from '../../../ui/domain/feed.ts'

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
