export interface Transfer {
  updateProgress: number | null
  updatePhase: string
  downloadId: string
  downloadSource: string
  cancelling: boolean
  updateSpeed: number
  updateEta: number
  updateBytes: number
  downloadSize: number
}

interface ProgressEvent {
  progress: number
  phase?: string
  downloadId?: string
  source?: string
  total?: number
  bytes?: number
  speed?: number
  eta?: number
}

// A transfer owns progress and cancellation. The offer and the deferred
// version outlive individual attempts and must not be reset with the counters.
export function resetTransfer(s: Transfer) {
  s.updateProgress = null
  s.updatePhase = ''
  s.downloadId = ''
  s.cancelling = false
  s.downloadSource = ''
  s.updateSpeed = s.updateEta = s.updateBytes = s.downloadSize = 0
}

export function startTransfer(s: Transfer, command: string) {
  resetTransfer(s)
  s.updatePhase = command === 'repair' ? 'repair' : 'check'
  s.updateProgress = 0
}

export function applyProgress(s: Transfer, event: ProgressEvent) {
  // A new download must not inherit cancellation or byte counters from a prior attempt.
  if (event.downloadId && event.downloadId !== s.downloadId) {
    resetTransfer(s)
    s.downloadId = event.downloadId
  }
  if (event.progress >= 100) {
    s.downloadId = ''
    s.cancelling = false
  }
  s.updatePhase = event.phase || 'download'
  if (event.total) s.downloadSize = event.total
  if (event.bytes !== undefined) s.updateBytes = event.bytes
  s.downloadSource = event.source || ''
  s.updateSpeed = event.speed || 0
  s.updateEta = event.eta || 0
  s.updateProgress = event.progress
}

export function blocksLaunch(s: Pick<Transfer, 'updateProgress' | 'updatePhase'>) {
  return s.updateProgress !== null && (s.updatePhase === 'install' || s.updatePhase === 'restart')
}
