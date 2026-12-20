import type { Sample } from '../../bridge/ipc'
import type { Server } from './model'
import { freshSample } from '../../../ui/domain/serverFreshness.ts'

// A pointer may land in a gap. Take the nearest sample in the requested
// direction instead of skipping a measurement before the gap.
export function stepTime(points: Sample[], cursor: number | null, key: string) {
  const first = points[0]?.time
  const last = points.at(-1)?.time
  if (first === undefined || last === undefined) return
  if (key === 'Home') return first
  if (key === 'End') return last
  const anchor = cursor ?? last
  if (key === 'ArrowRight' || key === 'ArrowUp')
    return points.find(point => point.time > anchor)?.time ?? last
  if (key === 'ArrowLeft' || key === 'ArrowDown') {
    for (let i = points.length - 1; i >= 0; i--)
      if (points[i]!.time < anchor) return points[i]!.time
    return first
  }
  return undefined
}

export function currentPlayers(server: Server | undefined, refreshed: number, now: number) {
  return server?.online && freshSample(refreshed, now) ? server.players : null
}
