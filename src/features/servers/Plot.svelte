<script lang="ts">
  import { onMount } from 'svelte'
  import { chartHint } from '../../../ui/domain/populationChart.ts'
  import { num } from '../../../ui/core/format.ts'
  import { left, right, ratio, paint, palette, savePlot } from './paint'
  import { stepTime } from './chart'
  import type { Series } from './history'

  let { series, loading, failed }: { series: Series; loading: boolean; failed: boolean } = $props()
  let canvas: HTMLCanvasElement
  let pointer = $state<{ time: number; period: string } | null>(null)
  const cursor = $derived(pointer?.period === series.period && pointer.time >= series.start && pointer.time <= series.end
    ? pointer.time : null)
  const hint = $derived(cursor == null ? null : chartHint(series, cursor))
  const index = $derived(hint?.point ? series.points.indexOf(hint.point) : series.points.length - 1)
  const title = $derived(hint?.label ?? (series.points.length ? 'Онлайн' : ''))
  const caption = $derived.by(() => {
    if (!hint || cursor == null) return series.points.length
      ? [{ label: 'Наведите на график или используйте стрелки', color: '' }] : []
    if (series.lines.length === 1) {
      const reading = hint.point ? num(hint.point.players) + ' онлайн' : hint.note
      return [{ label: [hint.time, reading].filter(Boolean).join(' · '), color: '' }]
    }
    const at = cursor
    return series.lines.map(line => {
      const sample = chartHint(line, at)
      return { label: line.name + ' · ' + (sample.point ? num(sample.point.players) : '—'), color: line.color }
    })
  })

  let keyboard = false
  let frame = 0
  let latest = 0
  function move(event: PointerEvent) {
    keyboard = false
    latest = event.clientX
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      const rect = canvas.getBoundingClientRect()
      if (rect.width <= 0 || canvas.clientWidth <= left + right) return
      const offset = (latest - rect.left) * canvas.clientWidth / rect.width
      const fraction = Math.max(0, Math.min(1, ratio(offset, left, canvas.clientWidth - right)))
      pointer = { time: series.start + fraction * (series.end - series.start), period: series.period }
    })
  }
  function clear() {
    cancelAnimationFrame(frame)
    frame = 0
    pointer = null
  }
  function focus() {
    const last = series.points.at(-1)
    if (last && cursor == null && !frame) {
      keyboard = true
      pointer = { time: last.time, period: series.period }
    }
  }
  function keydown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const time = stepTime(series.points, cursor, event.key)
    if (time === undefined) return
    event.preventDefault()
    clear()
    keyboard = true
    pointer = { time, period: series.period }
  }
  function draw() {
    if (!canvas?.clientWidth) return
    paint(canvas, canvas.clientWidth, canvas.clientHeight, Math.max(2, devicePixelRatio), series, palette(canvas), cursor)
  }
  $effect(() => draw())
  onMount(() => {
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  })
  export function save(name: string, source: string) {
    savePlot(series, palette(canvas), name, source)
  }
</script>

<div class="populationCaption">
  {#if title}<b>{title}</b>{/if}
  {#each caption as entry}
    <span style:border-left={entry.color ? '3px solid ' + entry.color : undefined}>{entry.label}</span>
  {/each}
</div>
<div class="plotBox">
  <canvas bind:this={canvas} class="populationPlot" role="slider" tabindex={series.points.length ? 0 : -1}
    aria-label="Онлайн по времени. Листайте замеры стрелками"
    aria-valuemin="0" aria-valuenow={Math.max(0, index)} aria-valuemax={Math.max(0, series.points.length - 1)}
    aria-valuetext={[title, ...caption.map(item => item.label)].join(' · ')}
    onpointermovecapture={move} onpointerdown={move} onpointerleave={() => { if (!keyboard) clear() }}
    onfocus={focus} onblur={clear} onkeydown={keydown}></canvas>
  <span class="emptyPlot" hidden={!!series.points.length} role="status">
    {loading ? 'Загружаем график…' : failed ? 'Не удалось загрузить график' : 'За этот период пока нет замеров'}
  </span>
</div>
