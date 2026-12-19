import { describe, expect, it } from 'vitest'
import { grouped, recent, type Entry, type Notices } from './model'

function notices(): Notices {
  const entries = Array.from({length: 6}, (_, i): Entry => ({
    id: String(i), title: 'Новость', kind: 'newspaper', count: i,
    date: '2026-12-20 11:0' + i + ':00', open() {},
  }))
  return { entries, count: 6, badge: 5, read: new Set(['5']), missed: () => new Set(['3']), mark() {} }
}

describe('Notification groups', () => {
  const noon = new Date(2026, 11, 20, 12).getTime()
  it('picks the three newest unseen entries and preserves feed order', () => {
    const data = notices()
    expect([...recent(data)]).toEqual(['4','2','1'])
    const rows = grouped(data, recent(data), true, noon)
    expect(rows.map(r => r.item.id)).toEqual(['4','2','1','3','0'])
    expect(rows.map(r => r.heading)).toEqual(['Пока вас не было','','','Сегодня',''])
    expect(rows[0]?.type).toBe('Новости · ×4')
    expect(data.entries.map(row => row.id)).toEqual(['0','1','2','3','4','5'])
  })

  it('drops read items from the summary and handles a missing timestamp', () => {
    const data = notices()
    data.entries[0]!.date = 'invalid'
    const summary = recent(data)
    data.read.add('4')
    const rows = grouped(data, summary, false, noon)
    expect(rows[0]?.item.id).toBe('2')
    expect(rows.find(r => r.item.id === '4')?.unread).toBe(false)
    expect(rows.at(-1)?.ago).toBe('')
    data.read = new Set(data.entries.map(r => r.id))
    expect(grouped(data, summary, true, noon)).toEqual([])
  })
})
