import { faultCommand } from './domain/fault.js'
// Report module loading failures even when the preview cannot start.
if (window.orbitPreview) {
  const report = (error) => window.__TAURI__.core.invoke('report', { data: { error: String(error) } })
  window.addEventListener('error', (e) => report(e.message))
  window.addEventListener('unhandledrejection', (e) => report(e.reason))
}
if (!window.orbitPreview) {
  const capture = (kind, stack) => {
    const message = faultCommand(kind, stack)
    window.__TAURI__.core.invoke('dispatch', { message }).catch(() => {})
  }
  window.addEventListener('error', (e) =>
    capture('error', e.error?.stack || e.filename + ':' + e.lineno + ':' + e.colno),
  )
  window.addEventListener('unhandledrejection', (e) =>
    capture('promise', e.reason instanceof Error ? e.reason.stack : ''),
  )
}
import('./app.js').then((app) => app.start())
