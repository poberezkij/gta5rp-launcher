import type { Runtime } from '../app/main.ts'
import type { Desktop } from '../bridge/ipc.ts'

// The shell creates the services once, after mounting and before startup.
export let runtime: Runtime
export function bindRuntime(services: Runtime) {
  runtime = services
}

export const invoke: Desktop['invoke'] = (name, ...args) => runtime.ipc.invoke(name, ...args)
