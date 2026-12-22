declare module '*/ui/preview.js' {
  export function checkWelcome(panel: HTMLDialogElement): Promise<void>
  export function smoke(receive: (event: import('./ipc').OrbitEvent) => void): Promise<void>
  export function runPreview(): Promise<void>
  export function checkIsolation(): Promise<void>
}
