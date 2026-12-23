import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { settingKeys } from '../src/domain/preferences.ts'

const text = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8').replaceAll('\r', '')

test('Terms and data notices have a consistent public contact and no pending placeholders', () => {
  const email = text('ui/legal/privacy.txt').match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i)?.[0]
  assert.ok(email)
  for (const file of ['terms', 'privacy', 'rights']) {
    const body = text('ui/legal/' + file + '.txt')
    assert.ok(body.includes(email), file)
    assert.doesNotMatch(body, /__CONTACT__|TODO|FIXME/)
    assert.ok(body.split('\n\n').every((b) => b.trim().includes('\n')), file)
  }
  assert.ok(text('README.md').includes(email))
  const official = text('ui/legal/terms.txt').match(/Официальный клиент можно получить на (\S+)\.$/m)
  assert.equal(official?.[1], 'https://gta5rp.com/download')
})

test('Imported preferences cannot consent to diagnostics, terms or registry changes', () => {
  assert.deepEqual(settingKeys.filter((key) => /agreement|consent|terms|directNotice|report|sentry/i.test(key)), [])
})

test('Accepted terms do not initiate any additional requests', async () => {
  const calls = []
  const before = { window: globalThis.window, document: globalThis.document, localStorage: globalThis.localStorage }
  try {
    globalThis.document = { body: { classList: { add() {}, remove() {} } }, querySelector() {}, getElementById() {} }
    globalThis.window = { __TAURI__: { core: { invoke: async (cmd, params) => {
      calls.push([cmd, params.action])
      return true
    } } } }
    globalThis.localStorage = {}
    const { bindRuntime } = await import('../src/core/runtime.ts')
    bindRuntime({ ipc: window.__TAURI__.core })
    const { welcome } = await import('../src/features/legal/controller.ts')
    await welcome()
    assert.deepEqual(calls, [['agreement', 'status']])
  } finally {
    Object.assign(globalThis, before)
  }
})

test('Windows notices include embedded components and versioned crate archives from the lock file', () => {
  const notices = text('ui/legal/licenses.txt')
  for (const component of ['WebView2LoaderStatic.lib', 'windows_x86_64_msvc', 'Inter', 'Montserrat', 'Simple Icons', 'Lucide', 'Feather'])
    assert.ok(notices.includes(component), component)
  for (const font of ['INTER', 'MONTSERRAT']) {
    assert.ok(notices.includes(text('ui/' + font + '-LICENSE.txt').trim()), 'Missing license for ' + font)
  }
  const lock = text('src-tauri/Cargo.lock')
  const sources = [...notices.matchAll(/^https:\/\/static\.crates\.io\/crates\/([^/]+)\/(.+)\.crate$/gm)]
  assert.ok(sources.length > 0)
  for (const [, name, file] of sources) {
    assert.ok(file.startsWith(name + '-'))
    assert.ok(lock.includes('name = "' + name + '"\nversion = "' + file.slice(name.length + 1) + '"'), file)
  }
})
