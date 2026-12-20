import { expect, it, vi } from 'vitest'
import { prepareStorage, savePreference, storedArray } from '../../../ui/core/storage.ts'
import { journal, redactPaths, showJournal } from '../../../ui/screens/diagnostics.ts'
import type { DialogModel } from './model'

const { showDialog } = vi.hoisted(() => ({
  showDialog: vi.fn<(_title: string, view: Extract<DialogModel, { kind: 'journal' }>) => void>(),
}))
vi.mock('../../../ui/screens/settingsView.ts', () => ({ showDialog }))
vi.mock('../../../ui/screens/releases.ts', () => ({ updateNote: () => '' }))

it('deduplicates truncated messages and clears the in-memory journal when WebView storage is full', () => {
  const localStorage: Storage = {
    length: 1, key: () => 'journal', removeItem: vi.fn(), clear: vi.fn(),
    getItem: () => '[null,{"at":5,"message":{}},{"at":3,"message":"previous"}]',
    setItem() { throw Error('quota') },
  }
  prepareStorage({ localStorage })
  const message = 'C:\\Games\\' + 'a'.repeat(400)
  journal('GTA V', message)
  journal('GTA V', message)
  expect(storedArray('journal')).toHaveLength(2)
  expect(JSON.stringify(storedArray('journal'))).not.toContain('Games')
  showJournal()
  const view = showDialog.mock.calls.at(-1)?.[1]
  expect(view?.text).toContain('previous')
  expect(view?.text).toContain('[локальный путь]')
  expect(view?.text).not.toContain('Games')
  view?.clear()
  expect(storedArray('journal')).toEqual([])
  expect(showDialog.mock.calls.at(-1)?.[1].text).not.toContain('previous')
})

it('redacts drive, UNC and remote locations without losing the next line', () => {
  const report = [
    'RAGE MP D:/Games/Legacy', 'Клиент \\\\machine\\share\\RAGE',
    'Лог file:///C:/Users/Example', 'Ошибка https://example.invalid/path?query=test',
    'Статус 404',
  ]
  expect(redactPaths(report.join('\n'))).toEqual([
    'RAGE MP [локальный путь]', 'Клиент [локальный путь]',
    'Лог [локальный путь]', 'Ошибка [ссылка]', 'Статус 404',
  ].join('\n'))
})

it('ignores malformed timestamps and does not let a future entry swallow the next error', () => {
  prepareStorage({})
  const now = Date.now()
  const message = 'Проверка'
  const area = 'Файлы'
  const history = [{ area, message, at: now + 60_000 }, { area, message, at: 1e30 }, { area, message, at: '1' }]
  savePreference('journal', JSON.stringify(history))
  journal(area, message)
  const entries = storedArray('journal')
  expect(entries).toHaveLength(2)
  expect(entries[1]).toMatchObject(history[0] ?? {})
})
