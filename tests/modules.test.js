import ts from 'typescript'
import { parse } from 'svelte/compiler'
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { changes } from '../src/domain/changelog.ts'

const ui = fileURLToPath(new URL('../ui/', import.meta.url))
const source = resolve(ui, '../src')
const read = path => readFileSync(path, 'utf8')

test('feature state has a single writer per field and no shared root object', () => {
  const metrics = JSON.parse(execFileSync(process.execPath, [resolve(source, '../scripts/Architecture-Metrics.mjs')]))
  assert.equal(existsSync(resolve(source, 'core/state.ts')), false)
  assert.deepEqual(Object.keys(metrics.storeImporters), [
    'core/windowState.ts', 'features/launch/session.ts', 'features/news/state.ts',
    'features/servers/state.ts', 'features/settings/state.ts', 'features/updates/state.ts',
  ])
  assert.deepEqual(metrics.outsideWriteSites, [])
  assert.deepEqual(Object.keys(metrics.layers).filter(key => key.startsWith('domain -> ')), ['domain -> domain'])
  assert.deepEqual(metrics.directWrites.sharedFieldNames, [])
  for (const file of Object.keys(metrics.storeImporters)) assert.ok(metrics.writesByFile[file] > 0, file)
})

test('play styles have a single owner', () => {
  for (const root of [ui, source]) {
    for (const name of readdirSync(root, { recursive: true })) {
      const file = resolve(root, name)
      if (name.endsWith('.css') && file !== resolve(source, 'styles/launch.css'))
        assert.doesNotMatch(read(file), /#play(?:\[|\.running|:disabled|\s*\{)/, name)
    }
  }
})

function moduleInfo(file) {
  const code = read(file)
  let scripts = [code]
  if (file.endsWith('.svelte')) {
    const { instance, module } = parse(code, { modern: true })
    scripts = [instance, module].filter(Boolean).map(block => code.slice(block.content.start, block.content.end))
  }
  const imports = new Map()
  let typesOnly = file.endsWith('.ts')
  for (const script of scripts) {
    const tree = ts.createSourceFile(file, script, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
    function scan(node) {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        const clause = ts.isImportDeclaration(node) ? node.importClause : node
        if (clause?.isTypeOnly) return
        const bindings = clause?.namedBindings ?? clause?.exportClause
        if (!clause?.name && bindings?.elements?.length && bindings.elements.every(item => item.isTypeOnly)) return
        if (node.moduleSpecifier) imports.set(node.moduleSpecifier.text, 'static')
      } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        assert.ok(node.arguments[0] && ts.isStringLiteral(node.arguments[0]), file)
        const specifier = node.arguments[0].text
        if (!imports.has(specifier)) imports.set(specifier, 'dynamic')
      }
      ts.forEachChild(node, scan)
    }
    scan(tree)
    typesOnly &&= tree.statements.every(node => ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)
      || ts.isImportDeclaration(node) && node.importClause?.isTypeOnly)
  }
  return { imports, typesOnly }
}

test('TypeScript, Svelte and preview modules are local, reachable and acyclic', () => {
  const modules = new Map()
  for (const root of [source, ui]) {
    for (const name of readdirSync(root, { recursive: true })) {
      if (!/\.(?:[cm]?[jt]sx?|svelte)$/.test(name)) continue
      if (root === ui) assert.match(name, /^preview(?:\.js$|[\\/].*\.js$)/, name)
      else assert.match(name, /\.(?:ts|svelte)$/, name)
      if (name.includes('.test.') || name.endsWith('.d.ts')) continue
      const file = resolve(root, name)
      modules.set(file, moduleInfo(file))
    }
  }
  const path = file => relative(source, file).replaceAll('\\', '/')
  const visited = new Set()
  const stack = new Set()
  let preview
  function visit(file) {
    if (visited.has(file)) return
    assert.ok(!stack.has(file), 'Cycle: ' + [...stack, file].map(path).join(' → '))
    stack.add(file)
    for (const [specifier, kind] of modules.get(file).imports) {
      if (/^svelte(?:\/|$)/.test(specifier)) continue
      const edge = path(file) + ' → ' + specifier
      assert.match(specifier, /^\.\.?\//, edge)
      const base = resolve(dirname(file), specifier)
      if (/\.(css|svg)$/.test(specifier)) {
        assert.ok(existsSync(base), edge)
        continue
      }
      const next = [base, base + '.ts', resolve(base, 'index.ts')].find(candidate => modules.has(candidate))
      assert.ok(next, edge)
      const owner = path(file).split('/')[0]
      const target = path(next).split('/')[0]
      if (owner === 'domain') assert.equal(target, 'domain', edge)
      if (owner === 'core' || owner === 'bridge') assert.ok(['core', 'domain', 'bridge'].includes(target), edge)
      if (owner === 'features') assert.ok(!path(next).endsWith('/events.ts'), edge)
      if (owner !== '..' && target === '..') {
        assert.equal(path(file), 'app/start.ts', edge)
        assert.equal(path(next), '../ui/preview.js', edge)
        assert.equal(kind, 'dynamic', edge)
        preview = next
        continue
      }
      visit(next)
    }
    stack.delete(file)
    visited.add(file)
  }
  assert.match(read(resolve(ui, 'index.html')), /<script\b[^>]*\bsrc=["']\.\.\/src\/app\/main\.ts["']/)
  visit(resolve(source, 'app/main.ts'))
  for (const [file, { typesOnly }] of modules) {
    if (!typesOnly && !path(file).startsWith('../')) assert.ok(visited.has(file), 'Unreachable: ' + path(file))
  }
  assert.ok(preview, 'Missing preview entry')
  visit(preview)
  for (const file of modules.keys()) {
    if (path(file).startsWith('../')) assert.ok(visited.has(file), 'Unreachable: ' + path(file))
  }
})

test('All screens and preview link with their named exports', async () => {
  const original = { window: globalThis.window, document: globalThis.document }
  try {
    globalThis.window = {}
    globalThis.document = { getElementById() {}, querySelector() {} }
    for (const screen of readdirSync(resolve(source, 'features'), { recursive: true })) {
      if (screen.endsWith('controller.ts')) await import('../src/features/' + screen.replaceAll('\\', '/'))
    }
    assert.equal(typeof (await import('../src/app/events.ts')).receive, 'function')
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

test('every direct npm package is referenced by source, tests, tooling or configured types', () => {
  const root = resolve(source, '..')
  const manifest = JSON.parse(read(resolve(root, 'package.json')))
  const config = JSON.parse(read(resolve(root, 'tsconfig.json')))
  const used = new Set(config.compilerOptions.types.map(name => '@types/' + name))
  const files = readdirSync(root).filter(name => name.endsWith('.config.ts'))
  for (const dir of ['src', 'tests', 'ui', 'scripts']) {
    for (const name of readdirSync(resolve(root, dir), { recursive: true })) {
      if (/\.(?:[cm]?[jt]s|svelte)$/.test(name)) files.push(resolve(root, dir, name))
    }
  }
  for (const file of files) {
    const code = read(resolve(root, file))
    for (const { fileName } of ts.preProcessFile(code, true, true).importedFiles) {
      if (!fileName.startsWith('.') && !fileName.startsWith('node:'))
        used.add(fileName.split('/').slice(0, fileName.startsWith('@') ? 2 : 1).join('/'))
    }
  }
  for (const command of Object.values(manifest.scripts)) used.add(command.split(/\s/)[0])
  const declared = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })
  assert.deepEqual(declared.filter(name => !used.has(name)), [], 'Check unused packages and implicit CLI/plugin references')
})
