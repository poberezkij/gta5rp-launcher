import test from 'node:test'
import assert from 'node:assert/strict'
import { stamp, num } from '../src/core/format.ts'

test('cached formatters retain the existing dates and readable server counts', () => {
  for (const date of ['2026-07-14', '2026-12-19T13:00:00Z', 'bad-date']) {
    const previous = new Date(date.includes('T') ? date : date + 'T12:00')
    assert.equal(stamp(date), previous.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' }))
  }
  for (const count of [0, 1000, 3671, 15422, 111]) {
    assert.equal(num(count), count.toLocaleString('ru').replace(/\s/g, ' '))
  }
})
