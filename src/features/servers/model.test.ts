import { expect, it } from 'vitest'
import { emptyMessage, filterRows, rows, updateLatency, type Model, type Row } from './model'

function model(): Model {
  return {
    servers: [
      { id: 'server1', name: 'Mirror', players: 123, max: 100, online: true },
      { id: 'server2', name: 'Eclipse', players: 75, max: 100, online: true },
      { id: 'server3', name: 'Blaine', players: 0, max: 500, online: false },
    ],
    favorites: new Set(['server3', 'server1']), selected: 'server2',
    order: 'favorites', checked: '', previous: false, snapshot: false, ping: true,
    query: '', favoritesOnly: false, slotsOnly: false, history: [],
    latency: item => ({ value: item.online ? item.players : null, summary: '' }),
    threshold: id => id === 'server3' ? 8 : undefined,
  }
}
const names = (list: Row[]) => list.map(row => row.server.name)

it('keeps preferred order and selection, sorting unavailable pings last without changing the source', () => {
  const view = model()
  const items = rows(view)
  expect(names(items)).toEqual(['Blaine', 'Mirror', 'Eclipse'])
  expect(names(items.filter(row => row.draggable))).toEqual(['Blaine', 'Mirror'])
  expect(items.find(row => row.selected)?.server.name).toBe('Eclipse')
  expect(names(rows({ ...view, order: 'ping' }))).toEqual(['Eclipse', 'Mirror', 'Blaine'])
  expect(names(rows({ ...view, order: 'online' }))).toEqual(['Mirror', 'Eclipse', 'Blaine'])
  expect(view.servers[0]?.name).toBe('Mirror')
})

it('preserves slot alerts offline without offering stale or over-capacity entries as free', () => {
  const view = model()
  const available = { ...view, slotsOnly: true }
  expect(names(filterRows(rows(view), available))).toEqual(['Eclipse'])
  const offline = rows({ ...view, previous: true, snapshot: true })
  expect(filterRows(offline, available)).toHaveLength(0)
  expect(offline.find(row => row.threshold === 8)?.server.name).toBe('Blaine')
  expect(offline.every(row => row.load === null && row.delta == null)).toBe(true)
  expect(names(filterRows(offline, { ...view, query: '  mIr ', favoritesOnly: true }))).toEqual(['Mirror'])
})

it('reuses unfiltered rows and keeps the configured order when filtering', () => {
  const view = model()
  const items = rows(view)
  expect(filterRows(items, { ...view, query: '  ' })).toBe(items)
  expect(names(filterRows(items, { ...view, favoritesOnly: true }))).toEqual(['Blaine', 'Mirror'])
  expect(names(items)).toEqual(['Blaine', 'Mirror', 'Eclipse'])
})

it('keeps only historical counts after expiry, even if a pending ping arrives', () => {
  const view = model()
  const items = rows({ ...view, previous: true })
  expect(items.find(row => row.server.id === 'server2')?.previous).toBe('75 / 100')
  expect(items.find(row => row.server.id === 'server3')?.previous).toBe('Недоступен')
  expect(items.every(row => !row.live && !row.load && row.delta === null)).toBe(true)
  expect(filterRows(items, { ...view, slotsOnly: true })).toEqual([])
  updateLatency(items, 'server2', { value: 5, summary: '5' }, 'ping')
  expect(items.every(row => row.latency?.value === null)).toBe(true)
})

it('reorders only a ping-sorted list when a single reply changes rank or expires', () => {
  const view = model()
  const items = rows({ ...view, order: 'ping' })
  const mirror = items.find(row => row.server.id === 'server1')
  updateLatency(items, 'server1', { value: 10, summary: '10' }, 'ping')
  expect(items[0]).toBe(mirror)
  updateLatency(items, 'server1', { value: null, summary: 'no reply' }, 'ping')
  expect(items[0]?.server.name).toBe('Eclipse')
  const favorites = rows(view)
  updateLatency(favorites, 'server2', { value: 1, summary: '1' }, 'favorites')
  expect(names(favorites)).toEqual(['Blaine', 'Mirror', 'Eclipse'])
})

it('distinguishes initial loading, a failed connection, offline filtering and an empty search', () => {
  const view = model()
  const empty = { ...view, servers: [] }
  expect(emptyMessage({ ...empty, loading: true }, view)).toContain('Получаем')
  expect(emptyMessage({ ...empty, issue: 'Сайт недоступен' }, view)).toBe('Сайт недоступен')
  expect(emptyMessage({ ...view, previous: true }, { ...view, slotsOnly: true })).toContain('свежих данных')
  expect(emptyMessage(view, { ...view, query: 'missing' })).toContain('запросу')
  expect(emptyMessage({ ...view, favorites: new Set() }, { ...view, favoritesOnly: true })).toContain('звезды')
})
