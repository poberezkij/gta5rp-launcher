import { afterEach, expect, it, vi } from 'vitest'
import type { DialogModel, Result } from './model'
import { observeService, showServices } from './controller.ts'
import { FEED_TIMEOUT_MS, serverRefresh, blogRefresh, projectRefresh } from '../../app/manualRefresh.ts'

const { post, showDialog } = vi.hoisted(() => ({
  post: vi.fn(async (_command: string) => {}),
  showDialog: vi.fn<(_title: string, view: DialogModel) => void>(),
}))
vi.mock('../settings/view.ts', () => ({ showDialog }))
vi.mock('../updates/releases.ts', () => ({ updateNote: () => '' }))
vi.mock('../../bridge/commands.ts', () => ({ post }))

afterEach(() => {
  for (const request of [serverRefresh, projectRefresh, blogRefresh]) request.finish()
  post.mockClear()
  vi.useRealTimers()
})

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

it('joins pending feed requests and allows another diagnostic run after a missing reply', () => {
  vi.useFakeTimers()
  projectRefresh.background()
  blogRefresh.background()
  const stop = start(vi.fn<Result>())
  expect(post.mock.calls.map(([command]) => command)).toEqual(['projects', 'devRefresh', 'refresh', 'history'])
  stop()
  serverRefresh.finish()
  vi.advanceTimersByTime(FEED_TIMEOUT_MS)
  post.mockClear()
  start(vi.fn<Result>())()
  expect(post.mock.calls.map(([command]) => command)).toEqual(['refresh', 'projects', 'devRefresh', 'history'])
})
