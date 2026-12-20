import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { changes } from '../ui/domain/changelog.ts'

const ui = fileURLToPath(new URL('../ui/', import.meta.url))
const read = path => readFileSync(path, 'utf8')

test('archive navigation and play states each have a single owner', () => {
  for (const root of [ui, resolve(ui, '../src')]) {
    for (const name of readdirSync(root, { recursive: true })) {
      const file = resolve(root, name)
      if (/\.(ts|svelte)$/.test(name) && !name.includes('.test.') && file !== resolve(ui, 'screens/updates.ts'))
        assert.doesNotMatch(read(file), /\bstate\.(archivePage|archiveYear|updatesTab)\s*=(?!=)/, name)
      if (name.endsWith('.css') && file !== resolve(ui, 'styles/launch.css'))
        assert.doesNotMatch(read(file), /#play(?:\[|\.running|:disabled|\s*\{)/, name)
    }
  }
})

test('UI modules are local, reachable and acyclic', () => {
  const visited = new Set()
  const stack = new Set()
  function visit(file) {
    if (visited.has(file)) return
    assert.ok(!stack.has(file), 'Cycle: ' + [...stack, file].map(f => relative(ui, f)).join(' → '))
    stack.add(file)
    // Check the runtime graph. Type-only references to the Svelte contracts
    // are checked by svelte-check and must never become runtime imports.
    const code = file.endsWith('.ts') ? stripTypeScriptTypes(read(file)) : read(file)
    const imports = code.replace(/\/\*\*[\s\S]*?\*\//g, '').matchAll(/(?:\bfrom\s+|\bimport\s*(?:\(\s*)?)['"]([^'"]+)['"]/g)
    for (const [, specifier] of imports) {
      assert.match(specifier, /^\.\.?\//)
      const next = resolve(dirname(file), specifier)
      assert.ok(!relative(ui, next).startsWith('..'), specifier)
      const owner = relative(ui, file).split(/[\\/]/)[0]
      const target = relative(ui, next).split(/[\\/]/)[0]
      if (owner === 'domain') assert.equal(target, 'domain', relative(ui, file) + ' → ' + specifier)
      if (owner === 'core' || owner === 'screens' || owner === 'shell') {
        assert.ok(!['events', 'events.ts'].includes(target), relative(ui, file) + ' → ' + specifier)
      }
      if (owner === 'core') assert.ok(['core', 'domain', 'icons.ts', 'brands.ts'].includes(target), specifier)
      visit(next)
    }
    stack.delete(file)
    visited.add(file)
  }
  // Svelte screens can also import the shared domain modules directly.
  const source = resolve(ui, '../src')
  for (const name of readdirSync(source, { recursive: true })) {
    assert.doesNotMatch(name, /\.[cm]?jsx?$/, 'Application modules must use TypeScript')
    if (!/\.(ts|svelte)$/.test(name) || name.includes('.test.')) continue
    const file = resolve(source, name)
    for (const [, specifier] of read(file).matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*)['"](\.[^'"]+\.(?:js|ts))['"]/g)) {
      const next = resolve(dirname(file), specifier)
      if (!relative(ui, next).startsWith('..')) visit(next)
    }
  }
  for (const name of readdirSync(ui, { recursive: true })) {
    if (/\.[cm]?jsx?$/.test(name)) assert.match(name, /^preview(?:\.js$|[\\/])/, name)
    if (!name.endsWith('.d.ts') && /\.(?:js|ts)$/.test(name)) assert.ok(visited.has(resolve(ui, name)), name)
  }
})

test('All screens and preview link with their named exports', async () => {
  const original = { window: globalThis.window, document: globalThis.document }
  try {
    globalThis.window = {}
    globalThis.document = { getElementById() {}, querySelector() {} }
    for (const screen of readdirSync(resolve(ui, 'screens'))) {
      if (screen.endsWith('.ts')) await import('../ui/screens/' + screen)
    }
    assert.equal(typeof (await import('../ui/events.ts')).receive, 'function')
    assert.equal(typeof (await import('../ui/preview.js')).runPreview, 'function')
  } finally {
    Object.assign(globalThis, original)
  }
})

test('Release notes keep the intro separate from change groups', () => {
  assert.deepEqual(changes('Альфа\n\n## Добавлено\n- Серверы\n## Исправлено\n- Запуск'), {
    intro: 'Альфа',
    groups: { Добавлено: ['Серверы'], Исправлено: ['Запуск'] },
  })
})

test('Current release notes render all bullets in the restart dialog', () => {
  const notes = read(resolve(ui, '../release-notes.md')).replaceAll('\r', '')
  const bullets = notes.split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2))
  assert.ok(bullets.length)
  assert.deepEqual(Object.values(changes(notes).groups).flat(), bullets)
})
