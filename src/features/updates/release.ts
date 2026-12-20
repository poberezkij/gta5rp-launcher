import { writable } from 'svelte/store'

export interface ReleaseBar {
  available: string
  afterGame: string
  progress: number | null
  sampledAt?: number
  progressText?: string
  detail?: string
  source: string
  cancelling: boolean
  canCancel: boolean
  cancel: () => void
  open: () => void
}

export const releaseBar = writable<ReleaseBar>()

export interface Changes {
  intro: string
  groups: Record<string, string[]>
}

export interface ReleasePrompt extends Changes {
  installed: string
  offered?: string
  size?: number
  isDeferred?: boolean
  canDefer?: boolean
  launching?: boolean
  running?: boolean
  held?: boolean
  close: () => void
  cancel?: () => void
  defer?: () => void
  install?: () => void
}
