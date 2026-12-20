import { expect, it } from 'vitest'
import { assess } from '../../../ui/domain/hardware.js'
import { capacity, percent } from './model'

it('keeps unknown capacity distinct from full storage', () => {
  expect(capacity(0, 10).usage).toBe(100)
  expect(percent(capacity(6, 8).usage)).toBe(25)
  expect(capacity(6, 8).info).toBe('Свободно 6 из 8 ГБ')
  for (const free of [NaN, -1, undefined, 12]) expect(capacity(free, 10).usage).toBeNull()
})

it('waits for scan results and distinguishes install and repair', () => {
  const advice = (pc: object) => assess(pc, 'Legacy', false).advice.join(' ')
  expect(advice({ scanned: false })).not.toMatch(/RAGE MP|папку GTA/)
  expect(advice({ scanned: true, rage: false })).toContain('установку RAGE MP')
  expect(advice({ rageRepair: true })).toContain('Восстановить')
  expect(advice({ rage: true })).not.toContain('RAGE MP')
})

it('keeps malformed display adapters and incomplete installation volume ungraded', () => {
  const { rows } = assess({ gpu: [null, {}], volumes: { default: { drive: 'D:' } } }, 'Legacy', false)
  expect(rows[1]?.[3]).toBeNull()
  expect(rows[3]?.[3]).toBeNull()
})
