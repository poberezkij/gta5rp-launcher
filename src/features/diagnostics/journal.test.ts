import { expect, it, vi } from 'vitest'
import { prepareStorage, storedArray } from '../../../ui/core/storage.js'
import { journal, redactPaths, showJournal } from '../../../ui/screens/diagnostics.js'
import type { DialogModel } from './model'

const { showDialog } = vi.hoisted(() => ({
  showDialog: vi.fn<(_title: string, view: Extract<DialogModel, { kind: 'journal' }>) => void>(),
}))
vi.mock('../../../ui/screens/settingsView.js', () => ({ showDialog }))
vi.mock('../../../ui/screens/releases.js', () => ({ updateNote: () => '' }))

it('deduplicates truncated messages and clears the in-memory journal when WebView storage is full', () => {
  const localStorage = {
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
