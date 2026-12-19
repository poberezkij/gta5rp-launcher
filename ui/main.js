import { prepareStorage } from './core/storage.js'
import { bindRuntime, invoke } from './core/runtime.js'

export function boot(services) {
  prepareStorage(window)
  bindRuntime(services)
  if (window.orbitPreview) {
    const report = (error) => invoke('report', { data: { error: String(error) } })
    window.addEventListener('error', (e) => report(e.message))
    window.addEventListener('unhandledrejection', (e) => report(e.reason))
  }
  return import('./app.js').then((app) => app.start())
}
