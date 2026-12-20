import { expect, it, vi } from 'vitest'
import { percent } from '../diagnostics/model'
import { search } from './filter'
import { panes, type SettingsModel } from './model'

function settings(developer = false): SettingsModel {
  const noop = () => {}
  return {
    pane: 'game', query: '', display: noop,
    prefs: { getItem: key => developer && key === 'developerSettings' ? 'true' : null },
    scanned: true, games: [{ edition: 'Legacy', platform: 'steam' }], preferred: 'Enhanced', choice: null,
    running: false, rage: false, rageRepair: false, startup: false, available: false,
    checking: false, updating: false, note: '', afterLaunch: 'open', cacheBytes: null,
    theme: { presets: [], skin: 'original', safeMode: false, restore: noop, select: id => id },
    winter: false, version: 'test', hardware: () => ({ refresh: async () => {}, requirements: noop }),
    post: vi.fn(), toggle: noop, change: noop, edition: vi.fn(),
    action: {
      checkPaths: noop, check: noop, repair: noop, transfer: noop, cache: noop,
      reset: noop, documents: noop, hide: noop, services: noop, history: noop,
      journal: noop, copy: noop, save: noop,
    },
  }
}

function visible(model: SettingsModel, text: string) {
  return search(panes(model), text, model).filter(group => group.visible)
}

it('keeps developer tools and inactive winter controls out of search', () => {
  const model = settings()
  expect(visible(model, 'журнал диагностики')).toHaveLength(0)
  expect(visible(settings(true), 'журнал диагностики').map(p => p.id)).toEqual(['developer'])
  expect(visible(model, 'снегопад')).toHaveLength(0)
  model.winter = true
  expect(visible(model, 'снегопад').map(p => p.id)).toEqual(['appearance'])
})

it('matches nested rows without starting background checks', () => {
  const model = settings()
  const machine = vi.spyOn(model, 'hardware')
  visible(model, '')
  expect(machine).not.toHaveBeenCalled()
  const hits = visible(model, 'кэш')
  expect(hits.map(p => p.id)).toEqual(['launcher'])
  const details = hits[0]?.blocks.find(block => block.matches.visible)
  expect(details?.details?.id).toBe('launcherData')
  expect(details?.matches.rows).toEqual([false, true, false])
  expect(model.post).not.toHaveBeenCalled()
})

it('only switches a missing preferred edition on explicit user action', () => {
  const model = settings()
  const [pick, choose] = panes(model).find(p => p.id === 'game')?.blocks[0]?.rows
    .map(row => row.controls[0]) ?? []
  if (pick?.kind !== 'button' || choose?.kind !== 'button') throw Error('Missing edition controls')
  pick.click()
  expect(model.post).toHaveBeenCalledWith('pickGame:Enhanced')
  expect(model.edition).not.toHaveBeenCalled()
  choose.click()
  expect(model.edition).toHaveBeenCalledWith('Legacy')
})

it('clamps diagnostic meters and distinguishes unavailable data from zero', () => {
  expect([null, NaN, Infinity, -3, 0, 3.6, 185].map(percent)).toEqual([null, null, null, 0, 0, 4, 100])
})

it('does not advertise a missing install during initial detection', () => {
  const model = settings()
  model.scanned = false
  const rows = panes(model).find(group => group.id === 'game')?.blocks[0]?.rows
  expect(rows?.[0]?.title).toContain('Проверяем')
  expect(rows?.[0]?.controls).toEqual([])
  expect(visible(model, 'не найдена')).toHaveLength(0)
})
