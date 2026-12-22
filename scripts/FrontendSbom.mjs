import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const read = file => JSON.parse(readFileSync(file, 'utf8'))
// npm sbom requires a version even for a private, unversioned UI package.
// Only version disposable inputs. Tauri remains the source of truth.
const { version } = read('src-tauri/tauri.conf.json')
const pkg = read('package.json')
const lock = read('package-lock.json')
mkdirSync('obj', { recursive: true })
mkdirSync('out/check', { recursive: true })
const cwd = mkdtempSync('obj/sbom-')
for (const entry of [pkg, lock, lock.packages['']]) entry.version = version
writeFileSync(join(cwd, 'package.json'), JSON.stringify(pkg))
writeFileSync(join(cwd, 'package-lock.json'), JSON.stringify(lock))
const result = execFileSync(process.execPath, [process.env.npm_execpath,
  'sbom', '--sbom-format=cyclonedx', '--package-lock-only', '--offline', '--ignore-scripts'], { cwd, maxBuffer: 8 * 1024 * 1024 })
const bom = JSON.parse(result)
if (bom.metadata.component.version !== version || !bom.components.length) throw Error('Incomplete SBOM')
writeFileSync(resolve('out/check/frontend.cdx.json'), result)
console.log('Frontend SBOM components:', bom.components.length)
