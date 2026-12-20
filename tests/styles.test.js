import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const styles = fileURLToPath(new URL('../src/styles/', import.meta.url))
const read = file => readFileSync(resolve(styles, file), 'utf8')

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
