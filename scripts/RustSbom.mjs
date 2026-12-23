// Build inputs for the selected Windows target, including proc macros and build scripts.
// Never serialize Cargo's local paths, registry credentials or environment.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function rustBom({ packages, resolve }, version) {
  const root = packages.find(p => p.id === resolve.root)
  if (root?.name !== 'gta5rp-launcher' || root.version !== version) throw Error('Wrong Cargo root or version')
  const ids = new Map()
  const components = packages.map(({ id, name, version, source }) => {
    const app = id === root.id
    if (!app && source !== 'registry+https://github.com/rust-lang/crates.io-index')
      throw Error('Review non-crates.io inputs before assigning package URLs')
    const ref = app ? 'launcher' : 'pkg:cargo/' + name + '@' + encodeURIComponent(version)
    ids.set(id, ref)
    return { type: app ? 'application' : 'library', name, version, 'bom-ref': ref, ...(!app && { purl: ref }) }
  })
  function ref(id) {
    if (!ids.has(id)) throw Error('Unknown Cargo dependency')
    return ids.get(id)
  }
  const dependencies = resolve.nodes.map(n => ({ ref: ref(n.id), dependsOn: n.dependencies.map(ref) }))
  if (new Set(dependencies.map(d => d.ref)).size !== packages.length || packages.length < 2)
    throw Error('Incomplete Rust dependency graph')
  return {
    bomFormat: 'CycloneDX', specVersion: '1.5', version: 1,
    metadata: { component: components.find(c => c.type === 'application') },
    components: components.filter(c => c.type === 'library'), dependencies,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { version } = JSON.parse(readFileSync('src-tauri/tauri.conf.json'))
  const metadata = execFileSync('cargo', ['metadata', '--locked', '--offline', '--format-version', '1',
    '--filter-platform', 'x86_64-pc-windows-msvc', '--manifest-path', 'src-tauri/Cargo.toml'], { maxBuffer: 32 * 1024 * 1024 })
  const bom = rustBom(JSON.parse(metadata), version)
  const notices = readFileSync('ui/legal/licenses.txt', 'utf8')
  for (const pkg of bom.components) {
    const archive = pkg.name + '-' + pkg.version + '.crate'
    if (!notices.includes('https://static.crates.io/crates/' + pkg.name + '/' + archive))
      throw Error('Missing Windows dependency notice for ' + archive)
  }
  writeFileSync('out/check/rust.cdx.json', JSON.stringify(bom, null, 2) + '\n')
  console.log('Windows Rust SBOM components:', bom.components.length)
}
