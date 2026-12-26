<script lang="ts">
  import { Icon, Tabs } from '../../components/ui'
  import { num } from '../../core/format.ts'
  import { periodsList, type History } from './history'
  import Plot from './Plot.svelte'

  let { history, model }: { history: History; model: History['model'] } = $props()
  let plot = $state<Plot>()
  let controls = $state<HTMLDivElement>()
  const data = $derived($model)
  const series = $derived(data?.series)
  const choices = $derived(history.servers.map(server => ({ server, line: series?.lines.find(row => row.id === server.id) })))
  const days = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
</script>

<div class="populationPanel" {@attach history.attach} data-server={history.item.id}
  data-period={$model?.series.period} data-source={$model?.series.external ? 'masterlist' : 'local'}>
  {#if data && series}
    <div class="populationControls" bind:this={controls}>
      <Tabs options={periodsList} value={series.period} label="Период графика" change={history.setPeriod} />
      <button class="savePlot" disabled={!series.points.length || data.loading}
        title={data.loading ? 'Загрузка данных…' : !series.points.length ? 'Нет данных для сохранения' : undefined}
        onclick={() => plot?.save(history.item.name, data?.source ?? '')}>
        <Icon name="download" />Сохранить PNG
      </button>
    </div>
    <span>Сравнить до трёх серверов · показатели для {history.item.name}</span>
    <div class="compareServers">
      {#each choices as { server, line } (server.id)}
        <button disabled={server.id === history.item.id || (!line && series.lines.length === 3)}
          aria-pressed={!!line} onclick={() => history.toggle(server)}>
          <i style:background={line?.color} aria-hidden="true"></i>{server.name}
        </button>
      {/each}
    </div>
    <div class="populationMetrics">
      {#each [data.players ?? data.previous, series.average, series.peak] as reading, i}
        <div><span>{[data.previous == null ? 'Сейчас' : 'Было', 'В среднем', 'Пик'][i]}</span><strong>{reading == null ? '—' : num(reading)}</strong></div>
      {/each}
    </div>
    <Plot bind:this={plot} {series} loading={data.loading} failed={data.failed} />
    <div class="populationFoot">
      <span role="status">{data.source}</span>
      {#if data.failed}
        <button class="retryPlot" disabled={data.loading} onclick={() => {
          controls?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
          history.retry()
        }}>Повторить загрузку</button>
      {/if}
      <span>Местное время</span>
    </div>
    <div class="weekdaySummary" hidden={!data.days.length}>
      {#if data.days.length}
        <span>Средняя заполненность {history.item.name} · от текущего лимита</span>
      {/if}
      {#each data.days as value, i}
        <div style:--level={Math.min(100, value ?? 0) + '%'}>{days[i]}<b>{value == null ? '—' : value + '%'}</b></div>
      {/each}
    </div>
    <div class="populationFoot"><span class="pingSummary">{data.ping}</span><span>{data.updated}</span></div>
  {/if}
</div>
