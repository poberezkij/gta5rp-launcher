import type { OrbitEvent } from '../src/bridge/ipc.ts'

// The isolated WebView test driver is loaded only with --preview.
export function checkWelcome(panel: HTMLDialogElement): Promise<void>
export function smoke(receive: (event: OrbitEvent) => void): Promise<void>
export function runPreview(): Promise<void>
