<script lang="ts">
  import { Icon, ServerBadge } from '../../components/ui'
  import { num } from '../../core/format.ts'
  import { trend, type Actions, type Row } from './model'
  import Grip from './Grip.svelte'

  let { row, actions, withTrend }: {
    row: Row; actions: Actions; withTrend: boolean
  } = $props()
  const server = $derived(row.server)
  const watch = $derived(!!row.threshold || !!row.load)
  const remaining = $derived(row.load?.remaining)
  const label = $derived(remaining == null ? '—' : remaining ? num(remaining) : 'Мест нет')
  const title = $derived(row.threshold ? 'Порог уведомления · ' + num(row.threshold) : 'Настроить уведомление о местах')
  const favoriteLabel = $derived(row.favorite ? 'Убрать из избранного' : 'В избранное')
  const latency = $derived(row.latency?.value)
  function moveFocus(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const item = (event.currentTarget as HTMLElement).parentElement
    const next = event.key === 'ArrowDown' ? item?.nextElementSibling
      : event.key === 'ArrowUp' ? item?.previousElementSibling
      : event.key === 'Home' ? item?.parentElement?.firstElementChild
      : event.key === 'End' ? item?.parentElement?.lastElementChild : null
    if (next) {
      event.preventDefault()
      next.querySelector<HTMLButtonElement>('.pickServer')?.focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      item?.closest('.serverPage')?.querySelector<HTMLInputElement>('.serverSearch input')?.focus()
    }
  }
  function favorite(event: MouseEvent) {
    // Removing a filtered row should keep keyboard focus inside the server page.
    const button = event.currentTarget as HTMLButtonElement
    const item = button.closest('.row')
    const neighbor = item?.nextElementSibling ?? item?.previousElementSibling
    const fallback = neighbor?.querySelector<HTMLButtonElement>('.star')
      ?? item?.closest('.serverPage')?.querySelector<HTMLButtonElement>('#favorites')
    actions.favorite(server.id)
    if (!button.isConnected) fallback?.focus()
  }
  const ping = $derived(latency == null ? 'hint' : latency < 70 ? 'good' : latency < 140 ? 'warn' : 'bad')
</script>

<div class={['row', { selected: row.selected }]} data-favorite={row.draggable ? server.id : undefined}>
  <button class="pickServer" onkeydown={moveFocus} aria-pressed={row.selected} onclick={() => actions.choose(server)}>
    <span class="serverName"><ServerBadge name={server.name} icon={server.icon} /><strong title={server.name}>{server.name}</strong></span>
    <span class="serverCount">
      {#if !row.live}
        {row.previous ? row.previous + ' · ранее' : 'Недоступен'}
      {:else}
        <span><strong>{num(server.players)}</strong>{#if row.load}<span>{' / ' + num(server.max)}</span>{/if}</span>
        {#if row.load}
          <span>{server.players > server.max ? '>100%' : row.load.percent + '%'}</span>
          <span class="capacityBar"><span style:width={row.load.percent + '%'} style:background={'var(--' + row.load.level + ')'}></span></span>
        {/if}
      {/if}
    </span>
    <span class="serverPlaces">{watch ? '' : '—'}</span>
    {#if withTrend}
      <span class="trend" title={row.delta == null ? 'Нет данных для сравнения' : 'Изменение онлайна за 15 минут'}
        style:color={row.delta ? row.delta > 0 ? 'var(--good)' : 'var(--warn)' : undefined}>
        <span class="metricLabel">За 15 мин</span> {trend(row.delta)}
      </span>
    {/if}
    {#if row.latency}
      <span class="latency" data-latency={server.id} title={row.latency.summary}
        style:color={'var(--' + ping + ')'}>
        <span class="metricLabel">Пинг</span> {latency == null ? '—' : latency + ' мс'}
      </span>
    {/if}
  </button>
  {#if row.draggable}<Grip {server} move={actions.move} />{/if}
  {#if watch}
    <button class={['watchServer', { hasRoom: !!remaining }]} {title} aria-pressed={!!row.threshold}
      aria-label={server.name + ' · ' + (remaining ? 'Свободно ' : '') + label + ' · ' + title}
      aria-haspopup="dialog"
      onclick={() => actions.configureSlots(server, remaining)}>
      <Icon name="bell" />
      <span>{#if remaining}<span class="metricLabel">Свободно</span>{' '}{/if}{label}</span>
    </button>
  {/if}
  <div class="serverActions">
    <button class="serverHistory" aria-haspopup="dialog" aria-label={'График онлайна · ' + server.name}
      onclick={() => actions.showHistory(server)}><Icon name="chart-column" /></button>
    <button class={['star', { marked: row.favorite }]} aria-pressed={row.favorite}
      title={favoriteLabel} aria-label={favoriteLabel + ' · ' + server.name}
      onclick={favorite}><Icon name="star" /></button>
  </div>
</div>
