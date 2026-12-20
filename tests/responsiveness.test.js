import test from 'node:test'
import assert from 'node:assert/strict'
import { observeDelays } from '../src/domain/responsiveness.ts'
import { importedSettings } from '../src/domain/preferences.ts'

test('Renderer delays record only fixed labels, once per minute, in foreground', () => {
  let callback
  const log = [], state = { visible: false, page: 'news' }
  class Observer {
    static supportedEntryTypes = ['longtask']
    constructor(fn) { callback = fn }
    observe({ type }) { assert.equal(type, 'longtask') }
  }
  observeDelays(undefined)
  observeDelays(Observer, () => state, (...args) => log.push(args))
  const run = (startTime, duration) => callback({getEntries: () => [{startTime, duration}]})
  run(0, 4000)
  state.visible = true
  run(4100, 1999)
  run(6100, 2500)
  run(8800, 4000)
  state.page = 'private text'
  run(69000, 3000)
  assert.deepEqual(log, [['Интерфейс', 'Новости · долгая задача 2.5 с'], ['Интерфейс', 'Лаунчер · долгая задача 3.0 с']])
})

test('Legacy mode cannot change direct launch or invalidate an otherwise valid export', () => {
  for (const launchMode of ['direct', 'official', 'rage'])
    assert.deepEqual(importedSettings({launchMode, skin:'oled'}, false), {skin:'oled'})
  assert.throws(() => importedSettings({launchMode:'unknown'}, false))
})
