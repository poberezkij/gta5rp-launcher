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

function checkCheckout(yaml) {
  const steps = yaml.split(/^\s*-\s+/m).filter(step => /uses:\s*actions\/checkout@/.test(step))
  assert.ok(steps.length)
  for (const step of steps) {
    assert.match(step, /uses: actions\/checkout@[^\n]+\n\s+with:\s*\n\s+persist-credentials: false\s*$/m)
    assert.equal(step.match(/persist-credentials:/g)?.length, 1)
  }
}

test('workflows use immutable actions and never persist checkout credentials', () => {
  const workflows = globSync('.github/workflows/*.{yml,yaml}')
  assert.ok(workflows.length)
  for (const path of workflows) {
    const yaml = read(path)
    assert.match(yaml, /^permissions:\s*\n  contents: read\s*$/m)
    assert.doesNotMatch(yaml, /pull_request_target|write-all|contents:\s*write/)
    for (const [, action] of yaml.matchAll(/\buses:\s*(\S+)/g))
      assert.match(action, /^[\w./-]+@[0-9a-f]{40}$/, path)
    checkCheckout(yaml)
    assert.throws(() => checkCheckout(yaml + '\n      - uses: actions/checkout@' + 'a'.repeat(40)))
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

test('the static site keeps assets and installer links valid at the root and a Pages subpath', () => {
  const html = read('site/index.html')
  const mirror = 'https://5rphub.ru/launcher/v1/GTA5RP-Launcher.exe'
  assert.ok(read('README.md').includes(mirror))
  assert.match(html, /property="og:image:alt" content="[^"]+"/)
  for (const base of ['https://5rphub.ru/', 'https://poberezkij.github.io/gta5rp-launcher/']) {
    const urls = Array.from(html.matchAll(/(?:href|src)="([^"#][^"]*)"/g), m => new URL(m[1], base).href)
    for (const asset of ['site.css', 'mark.svg']) {
      assert.ok(urls.includes(base + asset) && read('site/' + asset), asset + ' on ' + base)
    }
    assert.ok(urls.includes(mirror), 'installer on ' + base)
    const fonts = Array.from(read('site/site.css').matchAll(/url\("([^"]+\.woff2)"\)/g),
      ([, path]) => new URL(path, base + 'site.css').href)
    for (const subset of ['latin', 'cyrillic']) {
      const file = 'ui/inter-' + subset + '-wght-normal.woff2'
      assert.ok(fonts.includes(base + file) && existsSync(new URL('../' + file, import.meta.url)), file + ' on ' + base)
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
