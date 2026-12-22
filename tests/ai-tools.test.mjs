import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { filterOutput, verifyTool } from '../scripts/AIOutput.mjs'

test('RTK only receives text and a restricted environment', () => {
  const bytes = Buffer.from('hello'.repeat(100))
  const result = filterOutput(bytes, 'grep', (args, options) => {
    assert.deepEqual(args, ['pipe', '-f', 'grep'])
    assert.equal(options.input, bytes)
    assert.equal(options.env.RTK_TELEMETRY_DISABLED, '1')
    assert.equal(options.env.GITHUB_TOKEN, undefined)
    assert.equal(options.env.GH_TOKEN, undefined)
    return { status: 0, stdout: Buffer.from('hello'), stderr: Buffer.alloc(0) }
  })
  assert.equal(result.toString(), 'hello')
})

test('errors, warnings, unreadable input and failed filters retain the original', () => {
  const raw = Buffer.from('привет')
  for (const bytes of [Buffer.from('warning: unused'), Buffer.from('error[E0080]: invalid'),
    Buffer.from([0xff]), Buffer.alloc(10 * 1024 * 1024 + 1)]) {
    assert.equal(filterOutput(bytes, 'log', () => assert.fail('unexpected filter')), bytes)
  }
  const shorter = { status: 0, stdout: Buffer.from('ok'), stderr: Buffer.alloc(0) }
  for (const result of [{ ...shorter, status: 1 }, { ...shorter, stderr: Buffer.from('warning') },
    { ...shorter, stdout: Buffer.alloc(0) }, { ...shorter, stdout: Buffer.alloc(50) }]) {
    assert.equal(filterOutput(raw, 'log', () => result), raw)
  }
})

test('unknown executable fails verification before running', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ai-tools-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const path = join(dir, 'rtk.exe')
  writeFileSync(path, 'fixture')
  assert.throws(() => verifyTool('rtk.exe', dir), /SHA256/)
  assert.equal(readFileSync(path, 'utf8'), 'fixture')
})

test('failing tests keep their exit code and raw diagnostics without the optional tools', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'ai-output-'))
  t.after(() => rmSync(cwd, { recursive: true }))
  writeFileSync(join(cwd, 'fixture.mjs'), 'throw new Error("ошибка в fixture.mjs")')
  const cli = fileURLToPath(new URL('../scripts/AIOutput.mjs', import.meta.url))
  // Run a separate test harness outside the parent node:test worker.
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  const result = spawnSync(process.execPath, [cli, 'node', 'fixture.mjs'], { cwd, env })
  const logs = join(cwd, 'obj/ai-tools')
  assert.equal(result.status, 1)
  assert.match(result.stdout.toString(), /ошибка в fixture.mjs/)
  assert.deepEqual(result.stdout, readFileSync(join(logs, readdirSync(logs)[0])))
})
