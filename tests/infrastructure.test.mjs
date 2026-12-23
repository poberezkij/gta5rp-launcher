import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { checkPolicy } from '../scripts/CheckBundle.mjs'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')

test('engineering entry points have working local Markdown links', () => {
  for (const name of ['AGENTS.md', 'CONTRIBUTING.md', 'DESIGN.md', 'ROADMAP.md', 'SECURITY.md',
    'docs/testing/TESTING.md', 'docs/ai/README.md', 'tasks/README.md', 'docs/development/tools.md',
    'docs/modules/diagnostics.md', 'docs/security/safe-mode.md', 'docs/development/graphify.md',
    'docs/audits/infrastructure-2.md', 'docs/design-system/README.md', 'docs/security/launch.md',
    'docs/architecture/startup.md', 'docs/troubleshooting/recovery.md', 'docs/releases/verification.md']) {
    const base = new URL('../' + name, import.meta.url)
    for (const [, target] of read(name).matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(?:https?:|mailto:|#)/.test(target)) continue
      assert.ok(existsSync(new URL(target, base)), name + ' -> ' + target)
    }
  }
})

test('main window receives only the two event permissions', () => {
  const config = JSON.parse(read('src-tauri/tauri.conf.json'))
  assert.deepEqual(config.app.security.capabilities, [{
    identifier: 'main', windows: ['main'], permissions: ['core:event:allow-listen', 'core:event:allow-unlisten']
  }])
})

test('CSP precedes scripts and limits network and script origins', () => {
  const html = read('ui/index.html')
  checkPolicy(html)
  for (const mutation of ['SCRIPT-SRC *;', 'cOnNeCt-sRc *;'])
    assert.throws(() => checkPolicy(html.replace('default-src', mutation + 'default-src')))
  assert.throws(() => checkPolicy(html.replace(/<meta http-equiv=[^>]+>/, '<!-- $& -->')))
  for (const changed of [html.replace('connect-src', 'connect-src *'), '<script></script>' + html,
    html.replace('default-src', "script-src 'unsafe-eval';default-src"), html.replace('Content-Security-Policy', 'disabled')])
    assert.throws(() => checkPolicy(changed))
})
