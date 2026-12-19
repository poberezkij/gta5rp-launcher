import { flushSync, type ComponentProps } from 'svelte'
import MissingEdition from './MissingEdition.svelte'
import { mountDialog } from '../../app/dialog'
import { writable } from 'svelte/store'

type Phase = 'scanning' | 'ready' | 'setup' | 'edition' | 'choose' | 'refresh' | 'running' | 'waiting' | 'pending'
interface LaunchState {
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
  latency?: number
  server: string
  steps: { name: string; tone: 'idle' | 'active' | 'done'; status: string }[]
}

interface LaunchActions {
  play(): void
  settings(): void
  selectEdition(edition: string): void
  checkPaths(): void
  reveal(): void
  focusRage(): Promise<void>
  stopWait(): Promise<void>
}

export const launch = writable<LaunchState>({
  phase: 'scanning', step: 'check', label: 'Проверяем установку', hint: '',
  action: 'Проверка…', disabled: true, multiple: false, setup: false, choosing: false,
  waiting: false, reveal: false, rageRunning: false, ping: '', server: '', steps: [],
})
export const actions = writable<LaunchActions | undefined>()

// Windows sends phases independently of the page route. Keep the footer mounted throughout.
export const launchUi = {
  missingEdition(props: ComponentProps<typeof MissingEdition>) {
    return mountDialog(MissingEdition, props, 'editionFallback')
  },
  bind(handlers: LaunchActions) { flushSync(() => actions.set(handlers)) },
  update(value: LaunchState) { flushSync(() => launch.set(value)) },
}
