import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { changes } from '../ui/domain/changelog.js'
import { timeSince, duration } from '../ui/domain/sessions.js'

const ui = fileURLToPath(new URL('../ui/', import.meta.url))
const read = path => readFileSync(path, 'utf8')

test('UI modules are local, reachable and acyclic', () => {
  const visited = new Set()
  const stack = new Set()
  function visit(file) {
    if (visited.has(file)) return
    assert.ok(!stack.has(file), 'Cycle: ' + [...stack, file].map(f => relative(ui, f)).join(' → '))
    stack.add(file)
    const imports = read(file).matchAll(/(?:\bfrom\s+|\bimport\s*(?:\(\s*)?)['"]([^'"]+)['"]/g)
    for (const [, specifier] of imports) {
      assert.match(specifier, /^\.\.?\//)
      const next = resolve(dirname(file), specifier)
      assert.ok(!relative(ui, next).startsWith('..'), specifier)
      if (/^(core|domain)[\\/]/.test(relative(ui, file))) {
        assert.doesNotMatch(relative(ui, next), /^(screens|shell)[\\/]/)
      }
      visit(next)
    }
    stack.delete(file)
    visited.add(file)
  }
  visit(resolve(ui, 'main.js'))
  for (const name of readdirSync(ui, { recursive: true })) {
    if (name.endsWith('.js')) assert.ok(visited.has(resolve(ui, name)), name)
  }
})

test('All screens and preview link with their named exports', async () => {
  const original = { window: globalThis.window, document: globalThis.document }
  try {
    globalThis.window = {}
    globalThis.document = { getElementById() {}, querySelector() {} }
    assert.equal(typeof (await import('../ui/app.js')).start, 'function')
    assert.equal(typeof (await import('../ui/preview.js')).runPreview, 'function')
  } finally {
    Object.assign(globalThis, original)
  }
})

test('Session time respects boundaries and counts overlapping intervals once', () => {
  const history = [{ start: 8, end: 16 }, { start: 1, end: 10 }, { start: 18, end: 28 }]
  assert.equal(timeSince(history, 5, 20), 13)
  assert.equal(timeSince(history, 28, 30), 0)
  assert.equal(duration(3660000), '1 ч 1 мин')
})

test('Release notes keep the intro separate from change groups', () => {
  assert.deepEqual(changes('Альфа\n\n## Добавлено\n- Серверы\n## Исправлено\n- Запуск'), {
    intro: 'Альфа',
    groups: { Добавлено: ['Серверы'], Исправлено: ['Запуск'] },
  })
})
