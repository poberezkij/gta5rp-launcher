import { expect, it } from 'vitest'
import { nextChoice } from './choices'

const items = [
  { id: 'a', label: 'First' },
  { id: 'b', label: 'Disabled', disabled: true },
  { id: 'c', label: 'Last' },
]

it('wraps and skips disabled options in both directions', () => {
  expect(nextChoice(items, 0, 'ArrowRight')).toBe(2)
  expect(nextChoice(items, 2, 'ArrowRight')).toBe(0)
  expect(nextChoice(items, 0, 'ArrowLeft')).toBe(2)
  expect(nextChoice(items, 2, 'ArrowLeft')).toBe(0)
  expect(nextChoice(items, 2, 'Home')).toBe(0)
  expect(nextChoice(items, 0, 'End')).toBe(2)
})

it('leaves normal activation, invalid selection and empty groups to the caller', () => {
  expect(nextChoice(items, 0, 'Enter')).toBeUndefined()
  expect(nextChoice(items, 1, 'Home')).toBeUndefined()
  expect(nextChoice([], 0, 'ArrowLeft')).toBeUndefined()
})
