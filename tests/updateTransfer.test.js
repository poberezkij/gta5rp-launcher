import test from 'node:test'
import assert from 'node:assert/strict'
import { bindRuntime } from '../src/core/runtime.ts'
import { updates } from '../src/features/updates/state.ts'
import { prepareStorage } from '../src/core/storage.ts'
import { receiveUpdate } from '../src/features/updates/events.ts'
import { blocksLaunch } from '../src/domain/transfer.ts'
import { cancelDownload, checkUpdates, updateBar } from '../src/features/updates/releases.ts'
import { showUpdates } from '../src/features/updates/controller.ts'

const initial = { ...updates }

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const window = globalThis.window
  globalThis.window = { orbitPreview: false }
  t.after(() => {
    Object.assign(updates, initial)
    updateBar()
    if (window === undefined) delete globalThis.window
    else globalThis.window = window
  })
  prepareStorage({})
  const view = { commands: [], notices: [] }
  bindRuntime({
    ipc: { async invoke(_, { message }) { view.commands.push(message) } },
    launchUi: { update() {} },
    updatesUi: { bar(data) { view.bar = data }, render(_, model) { view.archive = model } },
    notify(message) { view.notices.push(message) },
    render() {}, notices() {},
  })
  return view
}

test('lost cancellation acknowledgement permits a retry for the same ID without releasing the transfer', t => {
  const view = setup(t)
  receiveUpdate({ progress: 10, downloadId: 'live', phase: 'download', bytes: 10, total: 100 })
  const sample = view.bar.sampledAt
  assert.equal(typeof sample, 'number')
  cancelDownload()
  cancelDownload()
  t.mock.timers.tick(14_999)
  assert.equal(view.bar.cancelling, true)
  t.mock.timers.tick(1)
  assert.equal(view.bar.cancelling, false)
  assert.equal(view.bar.canCancel, true)
  assert.equal(view.bar.progress, 10)
  assert.equal(view.bar.sampledAt, sample)
  assert.equal(updates.downloadId, 'live')
  assert.match(view.notices.at(-1), /Нет подтверждения/)
  checkUpdates(true)
  assert.equal(updates.checkingRelease, false)
  cancelDownload()
  assert.deepEqual(view.commands, ['cancelDownload:live', 'cancelDownload:live'])
  receiveUpdate({ downloadCancelled: true })
  assert.equal(view.bar.progress, null)
  assert.equal(view.bar.sampledAt, undefined)
  assert.equal(view.bar.canCancel, false)
  t.mock.timers.tick(20_000)
  assert.equal(view.notices.at(-1), 'Загрузка отменена')
  receiveUpdate({ progress: 35, bytes: 35, phase: 'download' })
  assert.equal(updates.updateProgress, null)
})

test('retries reset stale speed and continue from the reported prefix or zero on a server reset', t => {
  const view = setup(t)
  receiveUpdate({ progress: 0, downloadId: 'active', phase: 'download', total: 100 })
  receiveUpdate({ progress: 30, phase: 'download', bytes: 30 })
  assert.equal(view.bar.progressText, 'Докачка 30%')
  receiveUpdate({ progress: 38, phase: 'download', bytes: 38, speed: 5000, eta: 11 })
  assert.match(view.bar.detail, /~11 с/)
  receiveUpdate({ progress: 38, phase: 'retry', bytes: 38, source: 'GitHub' })
  assert.equal(view.bar.detail, 'GitHub')
  assert.equal(updates.updateSpeed, 0)
  assert.equal(updates.updateEta, 0)
  assert.equal(view.bar.canCancel, true)
  receiveUpdate({ progress: 0, phase: 'download', bytes: 0 })
  assert.equal(view.bar.progressText, 'Загрузка 0%')
  assert.equal(updates.updateBytes, 0)
  assert.equal(updates.downloadId, 'active')
})

test('old cancellation timers and failures cannot affect another download or a sealed install', t => {
  const view = setup(t)
  receiveUpdate({ progress: 2, downloadId: 'one' })
  cancelDownload()
  t.mock.timers.tick(8_000)
  receiveUpdate({ progress: 1, downloadId: 'two' })
  cancelDownload()
  receiveUpdate({ error: 'failed', command: 'cancelDownload:one' })
  t.mock.timers.tick(8_000)
  assert.equal(view.bar.cancelling, true)
  assert.equal(view.notices.length, 0)
  receiveUpdate({ progress: 100, phase: 'verify' })
  assert.equal(view.bar.cancelling, false)
  assert.equal(view.bar.canCancel, false)
  t.mock.timers.tick(20_000)
  for (const phase of ['verify', 'install', 'restart']) {
    receiveUpdate({ progress: 100, phase })
    receiveUpdate({ progress: 91, phase: 'retry' })
    receiveUpdate({ progress: 99, phase: 'download', downloadId: 'one' })
    receiveUpdate({ downloadCancelled: true })
    assert.equal(updates.updatePhase, phase)
    assert.equal(blocksLaunch(updates), phase !== 'verify')
  }
  assert.equal(view.notices.length, 0)
})

test('a failed archive check retains its own status during a concurrent download', t => {
  const view = setup(t)
  Object.assign(updates, { updatesTab: 'launcher', releaseFailed: true })
  receiveUpdate({ progress: 2, downloadId: 'live' })
  showUpdates()
  assert.equal(view.archive.failed, 'Не удалось проверить обновления')
  view.archive.check()
  assert.deepEqual(view.commands, [])
  receiveUpdate({ downloadCancelled: true })
  view.archive.check()
  view.archive.check()
  assert.deepEqual(view.commands, ['manualHistory'])
})
