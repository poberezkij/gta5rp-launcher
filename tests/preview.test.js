import { stripTypeScriptTypes } from 'node:module'
import { prepareStorage } from '../src/core/storage.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

globalThis.document = { getElementById() {}, querySelector() {} }
const replies = []
const listeners = new Map()
globalThis.window = {
  addEventListener(name, fn) { listeners.set(name, fn) },
  removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name) },
  __TAURI__: {core: {invoke(op, {data}) { assert.equal(op, 'report'); replies.push(data) }}},
}
globalThis.localStorage = { getItem() { return null } }
prepareStorage(globalThis)
const { bindRuntime } = await import('../src/core/runtime.ts')
bindRuntime({ ipc: window.__TAURI__.core, startupSteps: new Set() })
const preview = await import('../ui/preview.js')

test('smoke, soak and full checks link independently and only load on demand', async () => {
  for (const [file, name] of [['smoke','smoke'], ['soak','soak'], ['suite','runSuite']]) {
    const module = await import('../ui/preview/' + file + '.js')
    assert.equal(typeof module[name], 'function')
  }
  assert.equal(typeof preview.checkWelcome, 'function')
  assert.equal(preview.checkReportOffer, undefined)
  const seen = new Set()
  function staticImports(url) {
    if (seen.has(url.href)) return
    seen.add(url.href)
    const script = readFileSync(url, 'utf8')
    const source = url.pathname.endsWith('.ts') ? stripTypeScriptTypes(script) : script
    for (const [, path] of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) staticImports(new URL(path, url))
  }
  staticImports(new URL('../ui/preview.js', import.meta.url))
  for (const url of seen) assert.doesNotMatch(url, /\/preview\/(suite|smoke|soak|home|news|servers)\.js$/)
})

test('the first preview result stops both timers and survives late failures', async t => {
  const timers = new Map()
  for (const type of ['Interval', 'Timeout']) {
    t.mock.method(globalThis, 'set' + type, callback => { timers.set(type, callback); return type })
    t.mock.method(globalThis, 'clear' + type, key => timers.delete(key))
  }
  for (const first of ['failure', 'timeout']) {
    replies.length = 0
    await preview.runPreview()
    const deadline = timers.get('Timeout')
    const reject = listeners.get('unhandledrejection')
    assert.equal(timers.size, 2)
    if (first === 'timeout') deadline()
    reject({reason:'failed check'})
    deadline()
    assert.equal(replies.length, 1)
    assert.equal(replies[0].error, first === 'timeout' ? 'preview timeout' : 'failed check')
    assert.equal(timers.size, 0)
    assert.equal(listeners.size, 0)
  }
})

test('preview waits for the current banner source and reports a stalled poster', async () => {
  const { waitForBannerSources } = await import('../ui/preview/home.js')
  let images = [{ src: '' }]
  const hero = { querySelectorAll() { return images } }
  let checks = 0
  await waitForBannerSources(hero, async () => {
    if (++checks === 2) images = [{ src: 'https://i.ytimg.com/vi/example/cover.jpg' }]
  })
  assert.equal(checks, 2)
  await waitForBannerSources(hero, () => assert.fail('ready banners must not wait'))
  images.push({ src: '' })
  await assert.rejects(waitForBannerSources(hero, async () => {}), /banner source/i)
})
