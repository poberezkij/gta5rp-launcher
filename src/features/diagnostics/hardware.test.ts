import { expect, it } from 'vitest'
import { assess } from '../../../ui/domain/hardware.ts'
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

it('grades only native measurements, without coercion from strings, objects or invalid ranges', () => {
  for (const pc of [
    null, undefined, { cpu: {}, build: '26100', ram: '16', gpu: [{ name: 'RTX 3060', vram: '8' }] },
    { cpu: [], build: -1, ram: Infinity, gpu: [{ name: 'RTX 3060', vram: -2 }] },
    { build: 26100.5, ram: 7.5, gpu: [{ name: 'RTX 3060', vram: Infinity }] },
  ]) {
    const result = assess(pc, 'Enhanced', true)
    expect(result.tier).toBeNull()
    expect(result.rows.map(row => row[3])).toEqual([null, null, null, null, null])
    expect(result.advice.join(' ')).not.toContain('установку RAGE MP')
  }
})

it('rejects impossible space and unknown storage types instead of asserting an SSD or an HDD', () => {
  const disk = { drive: 'D:', total: 1024, free: 320, ssd: true }
  const check = (volume: unknown) => assess({ volumes: { Enhanced: volume } }, 'Enhanced', true)
  for (const invalid of [{ free: 1025 }, { free: -1 }, { free: Infinity }, { total: 0 }, { drive: null }]) {
    const result = check({ ...disk, ...invalid })
    expect(result.disk).toBeUndefined()
    expect(result.rows[3]?.[3]).toBeNull()
    expect(result.advice.join(' ')).not.toContain('Освободите место')
  }
  expect(check({ ...disk, ssd: 'false' }).rows[3]?.[3]).toBeNull()
  expect(check({ ...disk, free: 0 }).advice.join(' ')).toContain('Освободите место')
  expect(check({ ...disk, drive: 'D:/mount/private/' }).disk?.drive).toBe('')
})

it('uses the game volume only after discovery and keeps adapter order on repeated checks', () => {
  const gpu = Object.freeze([{ name: 'Intel UHD', vram: 0.1 }, { name: 'RTX 3060', vram: 8 }])
  const disk = { drive: 'D:', total: 1000, free: 500, ssd: true }
  const volumes = { default: { ...disk, drive: 'C:', free: 60 }, Enhanced: disk }
  const check = (scanned: boolean, installed: boolean) => assess({ volumes, gpu, scanned }, 'Enhanced', installed)
  expect(check(false, false).disk).toBeUndefined()
  expect(check(true, false).rows[3]?.[3]).toBe(0)
  expect(check(true, true).disk?.drive).toBe('D:')
  expect(check(true, true).rows[1]?.[2]).toContain('RTX 3060')
  expect(gpu[0]?.name).toBe('Intel UHD')
})
