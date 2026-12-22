import type { GameReport, PathTarget } from './game'
import type { HardwareAssessment } from '../../domain/hardware.ts'

export type Machine = {
  data?: HardwareAssessment & {
    edition: string
    scanned: boolean
    rageRepair: boolean
    installed: boolean
    rage: boolean
    usage: number | null
    usable?: number
    available?: number
  }
  refresh: () => Promise<void>
  requirements: () => void
}

export function percent(n: number | null): number | null {
  return n !== null && Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : null
}

export function capacity(free?: number, total?: number) {
  if (free == null || !Number.isFinite(free) || !total || !Number.isFinite(total) || free < 0 || free > total) {
    return { usage: null, info: 'Нет данных' }
  }
  const format = (n: number) => n.toLocaleString('ru', { maximumFractionDigits: 1 })
  return { usage: 100 * (1 - free / total), info: 'Свободно ' + format(free) + ' из ' + format(total) + ' ГБ' }
}

type Action = () => void
type NoticeAction = { label: string; click: Action; primary?: boolean }
type PathCheck = { name: string; detail: string; ok?: boolean; pick?: Action }
type LogRow = { title: string; status: string }
export type Service = 'refresh' | 'projects' | 'devRefresh' | 'history'
export type Probe = { key: Service; label: string }
export type Result = (key: Service, ok: boolean) => void
export type ServiceCheck = {
  probes: Probe[]
  start: (receive: Result) => () => void
}

export type DialogModel =
  | { kind: 'diagnostic'; temporary?: boolean }
  | { kind: 'notice'; text: string; note?: string; id?: string; actions: NoticeAction[] }
  | { kind: 'game'; report: GameReport; select: (target: PathTarget) => void; retry: Action; close: Action }
  | { kind: 'paths'; text: string; button?: NoticeAction; checks?: PathCheck[] }
  | { kind: 'transfer'; copy: Action; apply: (text: string) => string | undefined }
  | { kind: 'journal'; text: string; clear: Action }
  | { kind: 'history'; attempts: LogRow[]; versions: LogRow[] }
  | { kind: 'services'; check: ServiceCheck }
