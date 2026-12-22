import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, createReadStream, mkdirSync, openSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isUtf8 } from 'node:buffer'

const dir = resolve('obj/ai-tools')
const pins = JSON.parse(readFileSync(new URL('./AITools.json', import.meta.url)))
const limit = 10 * 1024 * 1024 // RTK 1.4.0 pipe input cap
const env = {
  SystemRoot: process.env.SystemRoot,
  RTK_TELEMETRY_DISABLED: '1', RTK_NO_TOML: '1', RTK_RECALL: '0', RTK_TEE: '0'
}

export function verifyTool(name, folder = dir) {
  const path = join(folder, name)
  const hash = createHash('sha256').update(readFileSync(path)).digest('hex')
  if (hash !== pins.find(pin => pin.exe === name)?.sha256) throw new Error('SHA256 mismatch: ' + name)
  return path
}

export function filterOutput(raw, filter, run) {
  if (!raw.length || raw.length > limit || !isUtf8(raw) ||
    /\b(?:warnings?|panic|errors?(?!\.)|(?<!\b0 )failed)\b|предупреждение|ошибка/iu.test(raw.toString())) return raw
  const result = run(['pipe', '-f', filter], { input: raw, env, maxBuffer: limit, timeout: 15000 })
  if (result.error) throw result.error
  if (result.status !== 0 || result.stderr.length || !result.stdout.length ||
    result.stdout.length >= raw.length) return raw
  return result.stdout
}

// Commands run directly with their usual environment. Only RTK gets the restricted one.
function main([profile, ...args]) {
  if (profile === 'ast') {
    const [lang, pattern, path, replacement] = args
    if (!path || args.length > 4) throw new Error('ast LANGUAGE PATTERN PATH [REPLACEMENT]')
    const options = ['run', '--lang', lang, '--pattern', pattern, '--custom-languages=ignore']
    if (replacement) options.push('--rewrite', replacement)
    const result = spawnSync(verifyTool('ast-grep.exe'), [...options, '--', path], { env, stdio: 'inherit' })
    if (result.error) throw result.error
    return result.status ?? 1
  }

  const commands = new Map([
    ['status', ['git-status', 'git', 'status', '--short', '--branch', '--']],
    ['diff', ['git-diff', 'git', 'diff', '--no-ext-diff', '--no-color', '--']],
    ['log', ['git-log', 'git', 'log', '-20', '--format=%h %s%n%b%n---END---', '--']],
    ['grep', ['grep', 'rg', '-n', '--no-heading', '--']],
    ['files', ['find', 'git', 'ls-files', '--']],
    ['node', ['log', process.execPath, '--experimental-strip-types', '--test']],
    ['vitest', ['vitest', process.execPath, 'node_modules/vitest/vitest.mjs', 'run']],
    ['check', ['log', 'cargo', 'check']],
    ['test', ['cargo-test', 'cargo', 'test']],
    ['build', ['log', 'cargo', 'build']]
  ])

  let file
  let filter = 'log'
  let code = 0
  if (profile === 'errors' && args.length === 1) {
    file = args[0]
  } else {
    if (!commands.has(profile)) throw new Error('Use ' + [...commands.keys(), 'errors', 'ast'].join(', '))
    const [selected, command, ...base] = commands.get(profile)
    filter = selected
    mkdirSync(dir, { recursive: true })
    file = join(dir, profile + '-' + Date.now() + '-' + process.pid + '.log')
    const fd = openSync(file, 'wx', 0o600)
    try {
      const result = spawnSync(command, [...base, ...args], {
        cwd: command === 'cargo' ? 'src-tauri' : '.', stdio: ['ignore', fd, fd]
      })
      if (result.error) throw result.error
      code = result.status ?? 1
    } finally {
      closeSync(fd)
    }
  }

  const { size } = statSync(file)
  let shown
  if (code === 0 && size <= limit) {
    const raw = readFileSync(file)
    try {
      shown = filterOutput(raw, filter, (options, config) => spawnSync(verifyTool('rtk.exe'), options, config))
    } catch (error) {
      console.error(error.message)
      shown = raw
    }
  }
  console.error(`exit=${code} bytes=${size}->${shown?.length ?? size} raw=${file}`)
  if (shown) {
    process.stdout.write(shown)
    if (shown.length && shown.length < size && shown.at(-1) !== 10) process.stdout.write('\n')
  }
  else createReadStream(file).pipe(process.stdout)
  return code
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2))
