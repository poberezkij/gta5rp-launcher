// Read-only snapshot comparison. Run node scripts/Architecture-Metrics.mjs [project-root].
import { readdirSync, readFileSync } from 'node:fs'
import { posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'svelte/compiler'
import ts from 'typescript'

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('../', import.meta.url)), 'src')
const files = new Set(readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => resolve(entry.parentPath, entry.name).slice(root.length + 1).replaceAll('\\', '/'))
  .filter(name => /\.(ts|svelte)$/.test(name) && !name.includes('.test.') && !name.endsWith('.d.ts')).sort())

function scripts(file) {
  const code = readFileSync(resolve(root, file), 'utf8')
  if (file.endsWith('.ts')) return [code]
  const { module, instance } = parse(code, { modern: true })
  return [module, instance].filter(Boolean).map(({ content }) => code.slice(content.start, content.end))
}

// One directed edge per file pair. A value import takes precedence over a type import.
const edges = []
const functions = []
const bodies = new Map()
function reviewFunction(node, source, file) {
  let decisions = 0
  function visit(child) {
    if (ts.isFunctionLike(child)) return
    if (ts.isIfStatement(child) || ts.isIterationStatement(child, false) ||
        ts.isConditionalExpression(child) || ts.isCaseClause(child) || ts.isCatchClause(child)) decisions++
    ts.forEachChild(child, visit)
  }
  visit(node.body)
  const text = node.body.getText(source)
  const name = node.name?.getText(source) ?? '<anonymous>'
  const location = file + ':' + name + '@' + (source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1)
  functions.push({ location, decisions })
  if (ts.isBlock(node.body) && node.body.statements.length > 1) {
    if (!bodies.has(text)) bodies.set(text, [])
    bodies.get(text).push(location)
  }
}
const writes = []
// Keep the old binding so the same scanner can measure pre-split revisions.
const stores = new Map([
  ['core/state.ts', 'state'],
  ['core/windowState.ts', 'windowState'],
  ['features/launch/session.ts', 'launch'],
  ['features/servers/state.ts', 'serverState'],
  ['features/settings/state.ts', 'settingsState'],
  ['features/news/state.ts', 'newsFeed'],
  ['features/updates/state.ts', 'updates'],
])
const mutators = new Set(['add', 'delete', 'set', 'clear', 'push', 'pop', 'shift', 'unshift',
  'sort', 'reverse', 'splice', 'fill', 'copyWithin'])
for (const file of files) {
  const targets = new Map()
  const stateNames = new Map()
  function link(specifier, typeOnly = false) {
    if (!specifier?.startsWith('.')) return
    const base = posix.join(posix.dirname(file), specifier)
    const target = [base, base + '.ts', base + '/index.ts'].find(path => files.has(path))
    if (target) targets.set(target, typeOnly && targets.get(target) !== false)
    return target
  }

  // Only direct operations on a known store or its private backing object.
  function write(node, kind) {
    const path = []
    while (node && (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))) {
      path.unshift(node.name?.text ?? node.argumentExpression?.text ?? '[]')
      node = node.expression
    }
    if (!node || !ts.isIdentifier(node) || !stateNames.has(node.text)) return
    if (kind === 'assignment' && path.length > 1) kind = 'nestedAssignment'
    writes.push({ file, owner: stateNames.get(node.text), field: path[0] ?? '*', kind })
  }

  let source
  function scan(node) {
    if (ts.isFunctionLike(node) && node.body) reviewFunction(node, source, file)
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const clause = ts.isImportDeclaration(node) ? node.importClause : node
      const names = (clause?.namedBindings ?? clause?.exportClause)?.elements ?? []
      const onlyTypes = !!clause?.isTypeOnly || (!clause?.name && names.length > 0 && names.every(n => n.isTypeOnly))
      const target = link(node.moduleSpecifier?.text, onlyTypes)
      if (stores.has(target) && !onlyTypes && node.importClause) {
        for (const n of names)
          if (!n.isTypeOnly && (n.propertyName ?? n.name).text === stores.get(target)) stateNames.set(n.name.text, target)
      }
    } else if (ts.isVariableDeclaration(node) && stores.has(file) && node.name.text === stores.get(file)) {
      stateNames.set(node.name.text, file)
      if (node.initializer && ts.isIdentifier(node.initializer)) stateNames.set(node.initializer.text, file)
    } else if (ts.isImportTypeNode(node)) link(node.argument.literal?.text, true)
    else if (ts.isCallExpression(node)) {
      const fn = node.expression
      if (fn.kind === ts.SyntaxKind.ImportKeyword) link(node.arguments[0]?.text)
      if (ts.isPropertyAccessExpression(fn)) {
        if (fn.expression.text === 'Object' && fn.name.text === 'assign') write(node.arguments[0], 'objectAssign')
        if (mutators.has(fn.name.text)) write(fn.expression, 'collection')
      }
    } else if (ts.isBinaryExpression(node) && ts.isAssignmentOperator(node.operatorToken.kind))
      write(node.left, 'assignment')
    else if (ts.isDeleteExpression(node)) write(node.expression, 'delete')
    else if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(node.operator)) write(node.operand, 'update')
    ts.forEachChild(node, scan)
  }

  for (const code of scripts(file)) {
    source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
    scan(source)
  }
  for (const [target, typeOnly] of targets) edges.push({ file, target, typeOnly })
}

function counts(items, key) {
  const groups = Object.groupBy(items, key)
  return Object.fromEntries(Object.keys(groups).sort().map(k => [k, groups[k].length]))
}
function summarize(items) {
  const fields = Object.groupBy(items, w => w.field)
  const sharedFields = Object.keys(fields).sort().filter(k => new Set(fields[k].map(w => w.file)).size > 1)
  return { sites: items.length, files: new Set(items.map(w => w.file)).size,
    fields: Object.keys(fields).length, sharedFields: sharedFields.length, sharedFieldNames: sharedFields }
}

const runtime = edges.filter(e => !e.typeOnly)
const importers = file => new Set(runtime.filter(e => e.target === file).map(e => e.file))
const state = importers('core/state.ts')
const services = importers('core/runtime.ts')
const layer = file => file.split('/')[0]
const feature = file => file.startsWith('features/') && file.split('/')[1]
const cross = runtime.filter(e => feature(e.file) && feature(e.target) && feature(e.file) !== feature(e.target))
const layers = counts(runtime, e => layer(e.file) + ' -> ' + layer(e.target))
const directWrites = summarize(writes)
const writers = Object.groupBy(writes, w => w.field)
const importsOfStores = runtime.filter(e => stores.has(e.target))
const outsideWrites = writes.filter(w => w.file !== w.owner)
console.log(JSON.stringify({
  modules: files.size,
  mostDecisions: functions.sort((a, b) => b.decisions - a.decisions).slice(0, 10),
  identicalBodies: [...bodies.values()].filter(group => group.length > 1),
  runtimeEdges: runtime.length,
  typeOnlyEdges: edges.length - runtime.length,
  crossFeatureEdges: cross.length,
  crossFeatureStoreEdges: cross.filter(e => stores.has(e.target)).length,
  crossFeaturePairs: new Set(cross.map(e => feature(e.file) + '/' + feature(e.target))).size,
  layers,
  stateImporters: state.size,
  storeImporters: counts(importsOfStores, e => e.target),
  outsideWrites: summarize(outsideWrites),
  outsideWriteSites: outsideWrites.map(({ file, field, owner }) => ({ file, field, owner })),
  runtimeImporters: services.size,
  bothImporters: state.intersection(services).size,
  topLevelAssignments: summarize(writes.filter(w => w.kind === 'assignment')),
  directWrites,
  sharedFieldWriters: Object.fromEntries(directWrites.sharedFieldNames.map(field =>
    [field, [...new Set(writers[field].map(w => w.file))].sort()])),
  featureLinks: counts(cross, e => feature(e.file) + ' -> ' + feature(e.target)),
  writesByKind: counts(writes, w => w.kind),
  writesByFile: counts(writes, w => w.file),
}, null, 2))
