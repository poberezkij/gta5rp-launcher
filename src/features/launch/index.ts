import { flushSync, type ComponentProps } from 'svelte'
import MissingEdition from './MissingEdition.svelte'
import { mountDialog } from '../../app/dialog'
import { writable } from 'svelte/store'

import { nextLaunch, type LaunchState } from './state'

interface LaunchActions {
  play(): void
  settings(): void
  selectEdition(edition: string): void
  checkPaths(): void
  reveal(): void
  focusRage(): Promise<void>
  stopWait(): Promise<void>
}

let current: LaunchState = {
  phase: 'scanning', step: 'check', label: 'Проверяем установку', hint: '',
  action: 'Проверка…', disabled: true, multiple: false, setup: false, choosing: false,
  waiting: false, reveal: false, rageRunning: false, ping: '', server: '', steps: [],
}
export const launch = writable(current)
export const actions = writable<LaunchActions | undefined>()

// Windows sends phases independently of the page route. Keep the footer mounted throughout.
export const launchUi = {
  missingEdition(props: ComponentProps<typeof MissingEdition>) {
    return mountDialog(MissingEdition, props, 'editionFallback')
  },
  bind(handlers: LaunchActions) { flushSync(() => actions.set(handlers)) },
  update(value: LaunchState) {
    const next = nextLaunch(current, value)
    if (next === current) return
    current = next
    flushSync(() => launch.set(next))
  },
}
