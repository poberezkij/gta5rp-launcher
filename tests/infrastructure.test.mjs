import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { checkPolicy } from '../scripts/CheckBundle.mjs'
import { rustBom } from '../scripts/RustSbom.mjs'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')

test('engineering entry points have working local Markdown links', () => {
  for (const name of globSync(['*.md', 'docs/**/*.md', 'tasks/**/*.md', '.agents/skills/*/SKILL.md'])) {
    const base = new URL('../' + name, import.meta.url)
    for (const [, target] of read(name).replace(/^\x60\x60\x60[^]*?^\x60\x60\x60/gm, '').matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(?:https?:|mailto:|#)/.test(target)) continue
      assert.ok(existsSync(new URL(target, base)), name + ' -> ' + target)
    }
  }
})

test('workflows use immutable actions and never persist checkout credentials', () => {
  const workflows = globSync('.github/workflows/*.{yml,yaml}')
  assert.ok(workflows.length)
  for (const path of workflows) {
    const yaml = read(path)
    assert.match(yaml, /^permissions:\s*\n  contents: read\s*$/m)
    assert.doesNotMatch(yaml, /pull_request_target|write-all|contents:\s*write/)
    for (const [, action] of yaml.matchAll(/\buses:\s*(\S+)/g))
      assert.match(action, /^[\w./-]+@[0-9a-f]{40}$/, path)
    assert.match(yaml, /uses: actions\/checkout@[^\n]+\n\s+with:\s*\n\s+persist-credentials: false/)
  }
})

test('Rust SBOM excludes local paths and rejects stale versions or dangling dependencies', () => {
  const root = 'path+file:///private/project'
  const metadata = {
    packages: [{ id: root, name: 'gta5rp-launcher', version: '1.0.0' },
      { id: 'a', name: 'example', version: '1.1.0+build', source: 'registry+https://github.com/rust-lang/crates.io-index' }],
    resolve: { root, nodes: [{ id: root, dependencies: ['a'] }, { id: 'a', dependencies: [] }] },
  }
  const bom = rustBom(metadata, '1.0.0')
  assert.doesNotMatch(JSON.stringify(bom), /private/)
  assert.deepEqual(bom.dependencies[0].dependsOn, ['pkg:cargo/example@1.1.0%2Bbuild'])
  assert.throws(() => rustBom(metadata, '0.1.0'), /version/)
  metadata.resolve.nodes[0].dependencies.push('missing')
  assert.throws(() => rustBom(metadata, '1.0.0'), /Unknown/)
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
