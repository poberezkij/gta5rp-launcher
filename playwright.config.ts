import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/browser',
  timeout: 15_000,
  use: { channel: 'msedge', baseURL: 'http://127.0.0.1:46392' },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 46392 --strictPort',
    url: 'http://127.0.0.1:46392',
  },
})
