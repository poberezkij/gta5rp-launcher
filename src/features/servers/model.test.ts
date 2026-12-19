import { expect, it } from 'vitest'
import { filterRows, rows, type Model, type Row } from './model'

function model(): Model {
  return {
    servers: [
      { id: 'server1', name: 'Mirror', players: 123, max: 100, online: true },
      { id: 'server2', name: 'Eclipse', players: 75, max: 100, online: true },
      { id: 'server3', name: 'Blaine', players: 0, max: 500, online: false },
    ],
    favorites: new Set(['server3', 'server1']), selected: 'server2',
    order: 'favorites', checked: '', offline: false, ping: true,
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
  const offline = rows({ ...view, offline: true })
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
