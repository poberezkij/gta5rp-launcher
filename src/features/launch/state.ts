import type { Edition } from '../../domain/gameStatus.ts'

type Phase = 'scanning' | 'ready' | 'failed' | 'setup' | 'edition' | 'choose' | 'refresh' | 'running' | 'waiting' | 'pending'
export interface LaunchState {
  phase: Phase
  label: string
  hint: string
  action: string
  disabled: boolean
  edition?: Edition
  waiting: boolean
  ping: string
  latency?: number | null
}

export function nextLaunch(previous: LaunchState, value: LaunchState): LaunchState {
  if (previous.edition !== value.edition || previous.latency !== value.latency) return value
  for (const key of Object.keys(value) as (keyof LaunchState)[]) {
    if (previous[key] !== value[key]) return value
  }
  return previous
}
