<script lang="ts">
  import { flushSync } from 'svelte'
  import type { Readable } from 'svelte/store'
  import { Icon, Input, Tabs } from '../../components/ui'
  import { filterRows, sortOptions, type Actions, type Filters, type Model, type Row } from './model'
  import ServerRow from './ServerRow.svelte'

  let { model, actions, list, filters }: {
    model: Model; actions: Actions; list: Readable<Row[]>; filters: Readable<Filters>
  } = $props()
  let search: HTMLLabelElement
  const filtered = $derived(filterRows($list, $filters))
  const withTrend = $derived($list.some(row => row.delta != null))
  const unavailable = $derived(!model.servers.length || (model.offline && $filters.slotsOnly))

  function apply(query: string, slotsOnly: boolean, favoritesOnly: boolean) {
    flushSync(() => actions.filter(query, slotsOnly, favoritesOnly))
  }
  function reset() {
    apply('', false, false)
    search.querySelector('input')?.focus()
  }
</script>

<section class="serverPage">
  <div class="serverHead">
    <h1>Выбор сервера</h1>
    <span>{model.checked}</span>
    <button aria-label="Обновить список серверов" onclick={actions.refresh}><Icon name="refresh-cw" /></button>
    <button onclick={actions.back}>Назад<kbd>Esc</kbd></button>
  </div>
  <div class="tools">
    <label class="serverSearch" bind:this={search}>
      <Icon name="search" />
      <Input type="search" label="Поиск сервера" placeholder="Поиск сервера" value={$filters.query}
        oninputcapture={event => apply(event.currentTarget.value, $filters.slotsOnly, $filters.favoritesOnly)} />
    </label>
    <Tabs label="Сортировка серверов" options={sortOptions} value={model.order}
      change={key => {
        if (key === 'favorites' || key === 'online' || key === 'ping') actions.sort(key)
      }} />
    <button class="availableSlots" aria-pressed={$filters.slotsOnly}
      onclick={() => apply($filters.query, !$filters.slotsOnly, $filters.favoritesOnly)}>
      <Icon name="circle-check" />Есть места
    </button>
    <button id="favorites" class={{active: $filters.favoritesOnly}} aria-pressed={$filters.favoritesOnly}
      onclick={() => apply($filters.query, $filters.slotsOnly, !$filters.favoritesOnly)}>
      <Icon name="star" />Избранное
    </button>
  </div>
  <div class={['serverTable', { withPing: model.ping, withTrend }]}>
    <div class="serverColumns" hidden={!filtered.length}>
      <span>Сервер</span><span>Онлайн</span><span>Свободно</span>
      {#if withTrend}<span>За 15 мин</span>{/if}
      {#if model.ping}<span>Пинг</span>{/if}
      <span>График</span>
    </div>
    <div>
      {#each filtered as row (row.server.id)}
        <ServerRow {row} {actions} {withTrend} offline={model.offline} />
      {:else}
        <div class="serverEmpty">
          {#if unavailable}
            <span>Нет свежих данных о серверах</span>
            <button onclick={actions.retry}>Повторить</button>
          {:else}
            <span>Нет подходящих серверов</span>
            <button onclick={reset}>Сбросить фильтры</button>
          {/if}
        </div>
      {/each}
    </div>
  </div>
</section>
