// A transfer owns progress and cancellation. The offer and the deferred
// version outlive individual attempts and must not be reset with the counters.
export function resetTransfer(s) {
  s.updateProgress = null
  s.updatePhase = ''
  s.downloadId = ''
  s.cancelling = false
  s.downloadSource = ''
  s.updateSpeed = s.updateEta = s.updateBytes = s.downloadSize = 0
}

export function startTransfer(s, command) {
  resetTransfer(s)
  s.updatePhase = command === 'repair' ? 'repair' : 'check'
  s.updateProgress = 0
}

export function applyProgress(s, event) {
  if (event.downloadId) s.downloadId = event.downloadId
  if (event.progress >= 100) {
    s.downloadId = ''
    s.cancelling = false
  }
  s.updatePhase = event.phase || 'download'
  if (event.total) s.downloadSize = event.total
  if ('bytes' in event) s.updateBytes = event.bytes
  s.downloadSource = event.source || ''
  s.updateSpeed = event.speed || 0
  s.updateEta = event.eta || 0
  s.updateProgress = event.progress
}

export function blocksLaunch(s) {
  return s.updateProgress !== null && (s.updatePhase === 'install' || s.updatePhase === 'restart')
}
