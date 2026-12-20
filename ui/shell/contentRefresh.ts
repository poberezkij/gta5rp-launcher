import { post } from '../core/bridge.ts'
import { state } from '../core/state.ts'
import { canRefresh } from '../core/probes.ts'
import { contentSchedule } from '../domain/contentSchedule.ts'
import type { OrbitEvent } from '../../src/bridge/ipc.ts'

const clock = contentSchedule()

export function observeContent(data: OrbitEvent) {
  if (data.project || data.command === 'projects')
    clock.record('projects', !!data.project?.length && !data.unavailable)
  if (data.patches || data.command === 'devRefresh')
    clock.record('devRefresh', !!data.patches?.length && !data.unavailable)
}

export function refreshContent() {
  const active = !window.startInTray && !state.runningEdition && canRefresh() &&
    window.navigator?.onLine !== false && !window.orbitPreview
  for (const command of clock.due(active)) void post(command)
}
