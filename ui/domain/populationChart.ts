import type { Sample } from '../../src/bridge/ipc.ts'
import { dayAxis, hourRange, type PopulationRecord } from './population.ts'

const hour = 3600000
const day = 24 * hour
const pad = (n: number) => String(n).padStart(2, '0')
const clock = (d: Date) => pad(d.getHours()) + ':' + pad(d.getMinutes())
const date = (d: Date) => pad(d.getDate()) + '.' + pad(d.getMonth() + 1)

export const periods = { today: 'Сегодня', '24h': '24 часа', '7d': '7 дней', '30d': '30 дней' }
export type Period = keyof typeof periods
export type Range = Exclude<Period, 'today'>
export const apiRange = (period: Period): Range => period === 'today' ? '24h' : period
const cadence = { '24h': hour / 4, '7d': hour, '30d': day }

export function chartSeries(
  period: Period, now: number, remote: readonly Sample[], history: readonly PopulationRecord[], id: string,
) {
  const today = period === 'today'
  const start = today ? new Date(now).setHours(0, 0, 0, 0) : now - ({ '24h': day, '7d': 7 * day, '30d': 30 * day })[period]
  const end = today ? new Date(start).setHours(24) : now
  const usable = (p: { time: number; players?: number }): p is Sample =>
    Number.isFinite(p?.time) && p.time >= start && p.time <= now &&
    typeof p.players === 'number' && Number.isSafeInteger(p.players) && p.players >= 0
  let points = remote.filter(usable)
  const external = points.length > 0
  if (!external) {
    points = history.map(row => ({ time: row?.time, players: row?.counts?.[id] })).filter(usable)
  }
  // A repeated timestamp must not create a zero-width segment in the plot.
  if (points.some((point, index) => index > 0 && point.time <= (points[index - 1]?.time ?? -Infinity))) {
    const unique = new Map(points.map(point => [point.time, point]))
    points = [...unique.values()].sort((a, b) => a.time - b.time)
  }
  const interval = external ? cadence[apiRange(period)] : 2 * 60000
  const peak = points.length ? points.reduce((max, point) => Math.max(max, point.players), 0) : null
  const average = points.length ? Math.round(points.reduce((sum, p) => sum + p.players, 0) / points.length) : null
  const ticks = today
    ? dayAxis.map((label, i) => ({ label, time: new Date(start).setHours(i * 6) }))
    : Array.from({ length: 5 }, (_, i) => {
        const time = start + i * (end - start) / 4
        return { time, label: (period === '24h' ? clock : date)(new Date(time)) }
      })
  return { points, start, end, now, external, interval, peak, average, ticks, period }
}

// The chart stays at zero origin, with four evenly spaced, readable scale labels.
export function chartStep(peak: number) {
  const raw = Math.max(1, peak * 1.06 / 4)
  const base = 10 ** Math.floor(Math.log10(raw))
  const factor = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8].find(n => n * base >= raw) ?? 10
  return Math.ceil(base * factor)
}

export type ChartSeries = ReturnType<typeof chartSeries>
export function chartHint(series: ChartSeries, time: number) {
  const { period, now, end, points, interval } = series
  const at = Math.min(end - 1, time)
  const when = new Date(at)
  const daily = period === 'today'
  const label = daily ? hourRange(when.getHours()) :
    date(when) + (period === '30d' ? '' : ' · ' + clock(when))
  if (daily && at > now) return { label, note: when.getHours() > new Date(now).getHours() ? 'Час ещё не наступил' : 'Пока нет данных' }
  const point = points.reduce<Sample | null>((best, p) =>
    !best || Math.abs(p.time - at) < Math.abs(best.time - at) ? p : best, null)
  if (!point || Math.abs(point.time - at) > interval) return { label, note: 'Нет данных' }
  const sample = new Date(point.time)
  return {
    point,
    label: daily ? hourRange(sample.getHours()) : date(sample),
    time: period === '30d' ? '' : clock(sample),
  }
}
