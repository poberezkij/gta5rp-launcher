import test from 'node:test'
import assert from 'node:assert/strict'
import { contentSchedule } from '../src/domain/contentSchedule.ts'

test('Feed responses advance independent deadlines, including manual checks', () => {
  let m = 0
  const clock = contentSchedule(() => m * 60_000)
  clock.record('projects', true)
  clock.record('devRefresh', true)
  m = 9
  assert.deepEqual(clock.due(true), [])
  m = 10
  assert.deepEqual(clock.due(true), ['projects'])
  assert.deepEqual(clock.due(true), [])
  clock.record('projects', true)
  m = 15
  assert.deepEqual(clock.due(true), ['devRefresh'])
  clock.record('devRefresh', true)
  m = 18
  clock.record('projects', true)
  m = 20
  assert.deepEqual(clock.due(true), [])
  m = 35
  assert.deepEqual(clock.due(false), [])
  assert.deepEqual(clock.due(true), ['projects', 'devRefresh'])
  assert.deepEqual(clock.due(true), [])
})

test('Failure, suspended polling and missing IPC replies retain a bounded retry', () => {
  let m = 0
  const clock = contentSchedule(() => m * 60_000)
  assert.deepEqual(clock.due(true), [])
  clock.record('projects', false)
  clock.record('devRefresh', true)
  m = 2
  assert.deepEqual(clock.due(false), [])
  assert.deepEqual(clock.due(true), ['projects'])
  m = 3
  assert.deepEqual(clock.due(true), [])
  m = 4
  assert.deepEqual(clock.due(true), ['projects'])
  m = -60
  assert.deepEqual(clock.due(true), ['projects', 'devRefresh'])
})
