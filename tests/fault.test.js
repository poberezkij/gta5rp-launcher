import test from 'node:test'
import assert from 'node:assert/strict'
import { faultCommand } from '../ui/domain/fault.js'
test('error IPC includes source locations only', () => {
  const stack =
    'Error: secret secret\n at a (http://tauri.localhost/shell/layout.js:12:6)\n at file:///Users/Jane/test.js:1:2'
  assert.equal(faultCommand('error', stack), 'jsFault:error|ui/shell/layout.js:12:6')
  assert.ok(faultCommand('promise', stack.repeat(50)).length <= 160)
  assert.equal(faultCommand('promise', null), 'jsFault:promise|')
})
