import { expect, it } from 'vitest'
import { currentPlayers, stepTime } from './chart'

it('keyboard navigation does not skip measurements either side of a pointer in a gap', () => {
  const points = [100, 200, 400].map(time => ({ time, players: 100 }))
  expect(stepTime(points, 350, 'ArrowLeft')).toBe(200)
  expect(stepTime(points, 350, 'ArrowRight')).toBe(400)
  expect(stepTime(points, 200, 'ArrowUp')).toBe(400)
  expect(stepTime(points, 200, 'ArrowDown')).toBe(100)
  expect(stepTime(points, null, 'Home')).toBe(100)
  expect(stepTime(points, null, 'End')).toBe(400)
  expect(stepTime(points, 100, 'ArrowLeft')).toBe(100)
  expect(stepTime(points, 400, 'ArrowRight')).toBe(400)
  expect(stepTime(points, 200, 'Tab')).toBeUndefined()
  expect(stepTime([], null, 'End')).toBeUndefined()
})

it('current population survives local midnight but expires after three minutes', () => {
  const now = +new Date(2027, 0, 1, 0, 0, 15)
  const server = { id: 'server1', name: 'Mirror', players: 42, online: true, max: 100 }
  expect(currentPlayers(server, now - 60_000, now)).toBe(42)
  expect(currentPlayers(server, now - 180_000, now)).toBeNull()
  expect(currentPlayers(server, now + 1, now)).toBeNull()
  expect(currentPlayers({ ...server, online: false }, now, now)).toBeNull()
  expect(currentPlayers(undefined, now, now)).toBeNull()
})
