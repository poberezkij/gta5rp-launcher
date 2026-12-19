// Composition root injects the typed desktop services before the JS screens load.
export let runtime
export function bindRuntime(services) {
  runtime = services
}

export function invoke(command, args) {
  const call = runtime?.ipc.invoke ?? window.__TAURI__.core.invoke
  return args === undefined ? call(command) : call(command, args)
}
