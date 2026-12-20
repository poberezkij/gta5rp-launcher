import { expect, it, vi } from 'vitest'
import type { DialogModel, Result } from './model'
import { observeService, showServices } from '../../../ui/screens/diagnostics.ts'

const { post, showDialog } = vi.hoisted(() => ({
  post: vi.fn(async (_command: string) => {}),
  showDialog: vi.fn<(_title: string, view: DialogModel) => void>(),
}))
vi.mock('../../../ui/screens/settingsView.ts', () => ({ showDialog }))
vi.mock('../../../ui/screens/releases.ts', () => ({ updateNote: () => '' }))
vi.mock('../../../ui/core/bridge.ts', () => ({ post }))

function start(receive: Result) {
  showServices()
  const view = showDialog.mock.calls.at(-1)?.[1]
  if (view?.kind !== 'services') throw Error('Missing services')
  return view.check.start(receive)
}

it('marks a rejected IPC probe immediately and ignores unrelated or cancelled responses', () => {
  const receive = vi.fn<Result>()
  const stop = start(receive)
  expect(post.mock.calls.map(([command]) => command)).toEqual(['refresh', 'projects', 'devRefresh', 'history'])
  observeService({ error: 'failed', command: 'checkPaths' })
  observeService({ error: 'failed', command: 'projects' })
  stop()
  observeService({ releaseError: true })
  expect(receive).toHaveBeenCalledExactlyOnceWith('projects', false)
})

it('allows a retry and stops delivering a combined response after the dialog closes', () => {
  const old = vi.fn<Result>()
  const cancel = start(old)
  const latest = vi.fn<Result>(() => stop())
  const stop = start(latest)
  cancel()
  observeService({ offline: true, project: [], patches: [], history: [] })
  expect(old).not.toHaveBeenCalled()
  expect(latest).toHaveBeenCalledExactlyOnceWith('refresh', false)
})
