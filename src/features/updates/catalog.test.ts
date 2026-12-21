import { beforeEach, expect, it, vi } from 'vitest'
import { prepareStorage, appStorage } from '../../core/storage.ts'
import { windowState } from '../../core/windowState.ts'
import { newsFeed, setExcerpt, setExpanded } from '../news/state.ts'
import { updates } from './state.ts'
import { receiveNews } from '../news/events.ts'
import { receiveUpdate } from './events.ts'
import { archiveView, blogSnapshot } from '../../domain/catalog.ts'
import { entrySummary } from './archive'

const { render } = vi.hoisted(() => ({ render: vi.fn() }))
vi.mock('../../core/runtime.ts', () => ({
  runtime: { render, updatesUi: { bar: vi.fn() }, notices: vi.fn(), notify: vi.fn() },
}))
const initialNews = { ...newsFeed }
const initialUpdates = { ...updates }
const patch = { id: 'p-11', title: 'Праздник', date: '2026-01-01', lines: ['Зима', '- Снег'] }

beforeEach(() => {
  render.mockClear()
  Object.assign(windowState, { page: 'updates' })
  Object.assign(newsFeed, initialNews, { excerpts: {}, expanded: new Map() })
  Object.assign(updates, initialUpdates)
  prepareStorage({})
})

it('preserves the mounted blog on identical IPC data, but rerenders a changed source or same-ID edit', () => {
  const patches = [patch]
  receiveNews({ patches, cached: patch.date })
  receiveNews({ patches: structuredClone(patches), cached: patch.date })
  expect(render).toHaveBeenCalledTimes(1)
  expect(newsFeed.patches).toBe(patches)
  expect(newsFeed.excerpts[patch.id]).toBe(patch.lines)
  receiveNews({ patches: structuredClone(patches) })
  expect(render).toHaveBeenCalledTimes(2)
  expect(newsFeed.cacheBlog).toBe('')
  const revised = { ...patch, lines: ['Весна', '- Дождь'] }
  receiveNews({ patches: [revised] })
  expect(render).toHaveBeenCalledTimes(3)
  expect(newsFeed.excerpts[patch.id]).toBe(revised.lines)
  expect(newsFeed.patches?.[0]).toBe(revised)
})

it('reuses unchanged rows after a prepend and evicts only obsolete Dev Blog metadata', () => {
  const obsolete = { ...patch, id: 'p-1' }
  const fresh = { ...patch, id: 'p-12' }
  setExcerpt('article', ['Новость'])
  setExpanded('article', true)
  setExpanded(obsolete.id, true)
  receiveNews({ patches: [patch, obsolete] })
  receiveNews({ patches: [fresh, structuredClone(patch)] })
  expect(newsFeed.patches?.[1]).toBe(patch)
  expect(newsFeed.expanded.has(obsolete.id)).toBe(false)
  expect(newsFeed.excerpts[obsolete.id]).toBeUndefined()
  expect(newsFeed.excerpts.article).toEqual(['Новость'])
  expect(newsFeed.expanded.get('article')).toBe(true)
  expect(blogSnapshot([patch], [{ ...patch, count: 2 }])[0]?.count).toBe(2)
})

it('indexes a large blog once per snapshot, handles missing years and clamps the last page', () => {
  const rows = Array.from({ length: 426 }, (_, i) => ({
    ...patch, id: 'p-' + i, date: i < 21 ? '2026-01-01' : '2025-01-01',
  }))
  const first = archiveView(rows, '2026', 8, 20)
  expect(first.years).toEqual(['', '2026', '2025'])
  expect(first.items).toHaveLength(21)
  expect(first.page).toBe(1)
  expect(first.items[1]).toBe(rows[1])
  const same = archiveView(blogSnapshot(rows, structuredClone(rows)), '2026', 0, 20)
  expect(same.items).toBe(first.items)
  expect(same.years).toBe(first.years)
  const shortened = archiveView(rows.slice(21), '2026', 90, 20)
  expect(shortened.year).toBe('')
  expect(shortened.years).toEqual(['', '2025'])
  expect(shortened.page).toBe(20)
  expect(archiveView([], '', 0, 20).page).toBe(0)
})

it('retries failed persistence, skips redundant writes and still updates the version offer', () => {
  const release = { tag: 'v0.9.3', date: patch.date, body: 'Версия. Примечания\n## Исправлено\n- Ошибка' }
  const history = [release]
  const write = vi.fn((_data: string) => {})
    .mockImplementationOnce(() => { throw new Error('quota') })
  prepareStorage({ localStorage: new Proxy(appStorage, {
    set(target, key, value: string) {
      if (key === 'releaseCache') write(value)
      return Reflect.set(target, key, value)
    },
  }) })
  receiveUpdate({ history })
  expect(updates.releases).toBe(history)
  receiveUpdate({ history: structuredClone(history) })
  receiveUpdate({ history: structuredClone(history), available: '0.9.3', updateSize: 85 })
  expect(write).toHaveBeenCalledTimes(2)
  expect(updates.availableVersion).toBe('0.9.3')
  expect(updates.updateSize).toBe(85)
  expect(updates.releases).toBe(history)
  expect(entrySummary(release).notes).toEqual({ first: 'Версия', count: 1 })
  const corrected = [{ ...release, body: release.body + '\n- Опечатка' }]
  receiveUpdate({ history: corrected, available: null })
  expect(write).toHaveBeenCalledTimes(3)
  expect(appStorage.releaseCache).toBe(JSON.stringify(corrected))
  expect(updates.availableVersion).toBe('')
})

it('keeps condensed headings out of the reader and invalidates a revised blog body', () => {
  const summary = { ...patch, lines: ['Зима'], bodyRevision: 'a'.repeat(64) }
  receiveNews({ patches: [summary] })
  expect(newsFeed.excerpts[summary.id]).toBeUndefined()
  receiveNews({ patches: [structuredClone(summary)] })
  expect(render).toHaveBeenCalledTimes(1)
  receiveNews({ patches: [{ ...summary, bodyRevision: 'b'.repeat(64) }] })
  expect(render).toHaveBeenCalledTimes(2)
})
