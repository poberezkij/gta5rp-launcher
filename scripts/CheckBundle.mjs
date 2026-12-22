import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export function checkPolicy(html) {
  // Match the launcher's fixed head, not policy text inside a comment or template.
  const policy = /^<!doctype html>\s*<html lang="ru">\s*<head>\s*<meta charset="utf-8">\s*<title>[^<]*<\/title>\s*<meta http-equiv="Content-Security-Policy" content="([^"]+)">/i.exec(html)
  assert.ok(policy, 'Expected the launcher CSP immediately after the title')
  const rules = new Map()
  for (const rule of policy[1].split(';')) {
    const [directive, ...values] = rule.trim().split(/\s+/)
    const name = directive.toLowerCase()
    assert.ok(!rules.has(name), 'Duplicate CSP directive ' + name)
    rules.set(name, values)
  }
  assert.deepEqual(rules.get('default-src'), ["'self'"])
  assert.deepEqual(rules.get('connect-src'), ["'self'", 'ipc:', 'http://ipc.localhost'])
  for (const directive of ['script-src', 'script-src-elem', 'script-src-attr']) {
    if (rules.has(directive)) assert.deepEqual(rules.get(directive), ["'self'"])
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkPolicy(readFileSync('dist/index.html', 'utf8'))
  const files = readdirSync('dist', { recursive: true }).map(path => join('dist', path))
    .filter(path => statSync(path).isFile())
  assert.ok(!files.some(path => /\.(map|pem|key|pfx|toml|ps1)$/i.test(path)), 'Unexpected development file in dist')
  console.log(JSON.stringify({ bytes: files.reduce((n, path) => n + statSync(path).size, 0), files: files.length }))
}
