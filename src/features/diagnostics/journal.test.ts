import { expect, it, vi } from 'vitest'
import { prepareStorage, storedArray } from '../../../ui/core/storage.js'
import { journal, showJournal } from '../../../ui/screens/diagnostics.js'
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
  showJournal()
  const view = showDialog.mock.calls.at(-1)?.[1]
  expect(view?.text).toContain('previous')
  expect(view?.text).toContain('[локальный путь]')
  expect(view?.text).not.toContain('Games')
  view?.clear()
  expect(storedArray('journal')).toEqual([])
  expect(showDialog.mock.calls.at(-1)?.[1].text).not.toContain('previous')
})
