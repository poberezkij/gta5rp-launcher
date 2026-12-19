import { prepareStorage } from './core/storage.js'
prepareStorage(window)
// Report module loading failures even when the preview cannot start.
if (window.orbitPreview) {
  const report = (error) => window.__TAURI__.core.invoke('report', { data: { error: String(error) } })
  window.addEventListener('error', (e) => report(e.message))
  window.addEventListener('unhandledrejection', (e) => report(e.reason))
}
import('./app.js').then((app) => app.start())
