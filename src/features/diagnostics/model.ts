type Level = 0 | 1 | 2 | null
export type Machine = {
  data?: {
    edition: string
    installed: boolean
    rage: boolean
    tier: Level
    rows: [icon: string, label: string, name: string | null, level: Level, target: string][]
    usage: number | null
    usable: number
    available: number
    disk?: { total: number; free: number; drive: string }
    advice: string[]
  }
  refresh: () => Promise<void>
  requirements: () => void
}

export function percent(n: number | null): number | null {
  return n !== null && Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : null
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
  | { kind: 'notice'; text: string; note?: string; id?: string; actions: NoticeAction[] }
  | { kind: 'paths'; text: string; button?: NoticeAction; checks?: PathCheck[] }
  | { kind: 'transfer'; copy: Action; apply: (text: string) => string | undefined }
  | { kind: 'journal'; text: string; clear: Action }
  | { kind: 'history'; attempts: LogRow[]; versions: LogRow[] }
  | { kind: 'services'; check: ServiceCheck }
