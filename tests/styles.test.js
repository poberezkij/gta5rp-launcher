import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { presets } from '../src/domain/themes.ts'

const styles = fileURLToPath(new URL('../src/styles/', import.meta.url))
const read = file => readFileSync(resolve(styles, file), 'utf8')

test('design guide tracks runtime presets, typography and spacing', () => {
  const guide = read('../../DESIGN.md')
  const tokens = read('tokens.css')
  for (const { name, theme } of presets)
    assert.ok(guide.includes([name, theme.bg, theme.text, theme.accent].join(' | ')), name)
  const scale = names => names.map(name => {
    const match = tokens.match(new RegExp('--' + name + ':\\s*(\\d+)px;'))
    assert.ok(match, name)
    return match[1]
  }).join('/')
  assert.ok(guide.includes(scale(['type-control', 'type-body', 'type-title', 'type-page']) + ' CSS px'))
  assert.ok(guide.includes(scale([1, 2, 3, 4, 5, 6, 8].map(n => 'space-' + n)) + ' px'))
  for (const file of readdirSync(resolve(styles, '..'), { recursive: true }).filter(f => f.endsWith('.svelte')))
    assert.doesNotMatch(read('../' + file), /#[a-f\d]{6}(?:[a-f\d]{2})?\b/i, file + ' should read theme tokens')
})

test('desktop styles have a single entry point and resolve all local assets', () => {
  const links = read('../../ui/index.html').match(/<link rel="stylesheet"[^>]+>/g)
  assert.deepEqual(links, ['<link rel="stylesheet" href="../src/styles/index.css">'])
  const imports = Array.from(read('index.css').matchAll(/@import "\.\/([\w-]+\.css)";/g), m => m[1])
  const modules = readdirSync(styles).filter(name => name.endsWith('.css') && name !== 'index.css')
  assert.deepEqual([...imports].sort(), modules.sort())
  assert.ok(imports.indexOf('base.css') < imports.indexOf('tokens.css'))
  assert.equal(imports.at(-1), 'components.css')
  for (const name of imports) {
    for (const [, path] of read(name).matchAll(/url\(["']?([^)"']+)["']?\)/g)) {
      if (!path.startsWith('data:')) assert.ok(existsSync(resolve(styles, path)), name + ' → ' + path)
    }
  }
})
