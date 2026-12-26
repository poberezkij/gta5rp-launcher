import { backgroundFeed } from './manualRefresh.ts'
import { launch } from '../features/launch/session.ts'
import { canRefresh } from '../features/servers/probes.ts'
import { contentSchedule } from '../domain/contentSchedule.ts'
import type { OrbitEvent } from '../bridge/ipc.ts'

const clock = contentSchedule()

export function observeContent(data: OrbitEvent) {
  if (data.project || data.command === 'projects')
    clock.record('projects', !!data.project?.length && !data.unavailable)
  if (data.patches || data.command === 'devRefresh')
    clock.record('devRefresh', !!data.patches?.length && !data.unavailable)
}

export function refreshContent() {
  const active = !window.startInTray && !launch.runningEdition && canRefresh() &&
    window.navigator?.onLine !== false && !window.orbitPreview
  for (const command of clock.due(active)) backgroundFeed(command)
}
