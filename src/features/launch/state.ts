type Phase = 'scanning' | 'ready' | 'setup' | 'edition' | 'choose' | 'refresh' | 'running' | 'waiting' | 'pending'
export interface LaunchState {
  phase: Phase
  step: 'check' | 'game' | 'client'
  label: string
  hint: string
  action: string
  disabled: boolean
  edition?: string
  multiple: boolean
  setup: boolean
  choosing: boolean
  waiting: boolean
  reveal: boolean
  rageRunning: boolean
  ping: string
  latency?: number | null
  server: string
  steps: { name: string; tone: 'idle' | 'active' | 'done'; status: string }[]
}

// Timers change the action text every second. Keep an unchanged list of steps
// stable, and do not notify either component on unrelated server probes.
export function nextLaunch(previous: LaunchState, value: LaunchState): LaunchState {
  const { steps } = previous
  if (steps.length !== value.steps.length || steps.some((step, index) => {
    const next = value.steps[index]!
    return step.name !== next.name || step.tone !== next.tone || step.status !== next.status
  })) return value

  if (previous.edition !== value.edition || previous.latency !== value.latency) return { ...value, steps }
  for (const key of Object.keys(value) as (keyof LaunchState)[]) {
    if (key !== 'steps' && previous[key] !== value[key]) return { ...value, steps }
  }
  return previous
}
