import type { OrbitEvent } from '../../bridge/ipc.ts'
import { releaseSnapshot } from '../../domain/catalog.ts'
import { applyProgress, downloading, resetTransfer, startTransfer, type Transfer } from '../../domain/transfer.ts'
import type { ArchiveModel, ReleaseEntry } from './archive.ts'

interface UpdateState extends Transfer {
  updatesTab: ArchiveModel['tab']
  archiveYear: string
  archivePage: number
  version: string
  previewUpdate: boolean
  releases: ReleaseEntry[] | null
  availableVersion: string
  unsigned: boolean
  integrity: string
  afterGame: string
  heldVersion: string
  updateSize: number | null
  checkingRelease: boolean
  releaseFailed: boolean
  releaseRetryAt: number
  releaseSource: string
  manualUpdateCheck: boolean
}

const data: UpdateState = {
  updatesTab: 'game', archiveYear: '', archivePage: 0,
  version: '', previewUpdate: false, releases: null, availableVersion: '', unsigned: false,
  integrity: '', afterGame: '', heldVersion: '', updateSize: null,
  checkingRelease: false, releaseFailed: false, releaseRetryAt: 0, releaseSource: '', manualUpdateCheck: false,
  updateProgress: null, updatePhase: '', updateSpeed: 0, updateEta: 0, updateBytes: 0,
  downloadSize: 0, downloadSource: '', downloadId: '', cancelling: false,
}

export const updates: Readonly<UpdateState> = data

export function setVersion(version: string) { data.version = version }
export function markPreviewUpdate() { data.previewUpdate = true }
export function selectUpdateTab(tab: ArchiveModel['tab']) { data.updatesTab = tab }

export function setArchive(year: string, page = 0) {
  data.archiveYear = year
  data.archivePage = page
}

export function beginReleaseCheck(manual: boolean) {
  if (data.checkingRelease || data.updateProgress !== null) return false
  data.manualUpdateCheck = manual
  data.checkingRelease = true
  return true
}

export function completeReleaseCheck() {
  const manual = data.manualUpdateCheck
  data.checkingRelease = false
  data.manualUpdateCheck = false
  return manual
}

export function failReleaseCheck(retryAt: OrbitEvent['retryAt'], cached: ReleaseEntry[]) {
  data.releaseFailed = true
  data.releaseRetryAt = Number(retryAt) * 1000 || 0
  data.releaseSource = ''
  data.releases ??= cached
}

export function applyReleaseHistory(history: ReleaseEntry[], event: OrbitEvent) {
  data.releaseFailed = false
  data.releaseRetryAt = 0
  data.releaseSource = event.releaseSource === 'mirror' ? '5rphub.ru' : 'GitHub'
  data.releases = releaseSnapshot(data.releases, history)
  data.availableVersion = event.available ?? ''
  data.updateSize = event.updateSize ?? null
  data.unsigned = !!event.unsigned
  return data.releases
}

export function deferInstallation(version: string) { data.afterGame = version }

export function clearDeferred() {
  data.afterGame = ''
  data.heldVersion = ''
}

export function beginTransfer(command: string) {
  if (data.updateProgress !== null) return false
  clearDeferred()
  data.integrity = ''
  startTransfer(data, command)
  return true
}

export function receiveProgress(event: OrbitEvent & { progress: number }) {
  return applyProgress(data, event)
}

export function endTransfer(event: OrbitEvent) {
  resetTransfer(data)
  if (event.installDeferred) data.heldVersion = data.afterGame = event.installDeferred
  else if ('integrity' in event) data.integrity = 'Файл проверен. Восстановление не требуется.'
}

export function beginCancellation() {
  if (data.cancelling || !downloading(data)) return
  data.cancelling = true
  return data.downloadId
}

export function cancellationFailed(id: string) {
  if (data.downloadId !== id || !data.cancelling || !downloading(data)) return false
  data.cancelling = false
  return true
}
