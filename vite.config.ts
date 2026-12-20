import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const uiRoot = resolve('ui')

export default defineConfig({
  root: uiRoot,
  publicDir: false,
  plugins: [
    svelte({ configFile: false }),
    {
      name: 'launcher-local-assets',
      generateBundle(_, bundle) {
        // Keep document and intro URLs stable. Never copy untracked files from the UI directory.
        for (const name of ['star.svg', 'letters.svg', 'letters-light.svg',
          'legal/terms.txt', 'legal/rights.txt', 'legal/privacy.txt', 'legal/licenses.txt']) {
          let source = readFileSync(resolve(uiRoot, name), 'utf8')
          if (name === 'legal/licenses.txt') {
            const deps = new Set<string>()
            for (const chunk of Object.values(bundle)) {
              if (chunk.type !== 'chunk') continue
              for (const path of Object.keys(chunk.modules)) {
                const pkg = path.split('/node_modules/')[1]?.match(/^(@[^/]+\/)?[^/]+/)?.[0]
                if (pkg) deps.add(pkg)
              }
            }
            for (const pkg of [...deps].sort()) {
              const dir = resolve('node_modules', pkg)
              const license = readdirSync(dir).find(file => /^licen[cs]e(\.md|\.txt)?$/i.test(file))
              if (!license) throw Error('Missing license for ' + pkg)
              source += '\n\n' + pkg + '\n' + readFileSync(resolve(dir, license), 'utf8')
            }
          }
          this.emitFile({ type: 'asset', fileName: name, source })
        }
      },
    },
  ],
  build: {
    target: 'es2022',
    outDir: '../dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    modulePreload: false,
    rollupOptions: {
      output: { assetFileNames: asset => asset.names.find(name => name === 'logo.svg' || name === 'logo-light.svg') ?? 'assets/[name]-[hash][extname]' },
    },
  },
})
