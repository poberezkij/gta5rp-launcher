export const report = data => window.__TAURI__.core.invoke('report', { data })
export const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

export async function capture(name, before = 480, after = 240) {
  if (window.uiSmoke || (window.restartSmoke && name !== 'legal')) return
  await pause(before)
  await window.__TAURI__.core.invoke('capture', { name })
  await pause(after)
}

export const capturePreview = name => capture(name, 290, 150)
