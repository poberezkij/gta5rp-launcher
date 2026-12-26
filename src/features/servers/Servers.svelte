<script lang="ts">
  import { flushSync, untrack } from 'svelte'
  import { on } from 'svelte/events'
  import { Icon, Input, Tabs } from '../../components/ui'
  import { emptyMessage, filterRows, rows, sortOptions, updateLatency, type Actions, type Latency, type Model } from './model'
  import { serverRefresh } from '../../app/manualRefresh'
  import ServerRow from './ServerRow.svelte'

  let props: { initial: Model; handlers: Actions } = $props()
  const { initial, handlers } = untrack(() => props)
  let model = $state.raw<Model>(initial)
  let actions = $state.raw<Actions>(handlers)
  let list = $state(rows(initial))
  let query = $state(initial.query)
  let slotsOnly = $state(initial.slotsOnly)
  let favoritesOnly = $state(initial.favoritesOnly)
  let search: HTMLLabelElement
  let table: HTMLDivElement
  const filtered = $derived(filterRows(list, { query, slotsOnly, favoritesOnly }))
  const withTrend = $derived(list.some(row => row.delta != null))
  const unavailable = $derived(!list.length || (model.previous && slotsOnly))

  export function latency(id: string, value: Latency) {
    updateLatency(list, id, value, model.order)
  }
  export function threshold(id: string, count?: number) {
    const row = list.find(item => item.server.id === id)
    if (row) row.threshold = count
  }
  export function update(next: Model, callbacks: Actions) {
    model = next
    actions = callbacks
    list = rows(next)
    query = next.query
    slotsOnly = next.slotsOnly
    favoritesOnly = next.favoritesOnly
  }
  function apply(text: string, slots: boolean, favorites: boolean) {
    flushSync(() => {
      query = text
      slotsOnly = slots
      favoritesOnly = favorites
      actions.filter(query, slots, favorites)
    })
  }
  function searchKey(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key === 'Escape' && query) {
      event.preventDefault()
      apply('', slotsOnly, favoritesOnly)
      search.querySelector('input')?.focus()
    }
    if (event.key === 'ArrowDown' && event.target instanceof HTMLInputElement && filtered.length) {
      event.preventDefault()
      table.querySelector<HTMLButtonElement>('.pickServer')?.focus()
    }
  }
  function reset() {
    apply('', false, false)
    search.querySelector('input')?.focus()
  }
</script>

<section class="serverPage" {@attach node => on(node, 'keydown', searchKey)}>
  <div class="serverHead">
    <h1>Серверы</h1>
    {#if list.length}
      <span class="resultCount" aria-label="Показано серверов" role="status">{filtered.length} из {list.length}</span>
    {/if}
    <span class="serverChecked">{model.checked}</span>
    <button class="refreshAction" aria-label="Обновить список серверов" title="Обновить список серверов"
      aria-busy={$serverRefresh} aria-disabled={$serverRefresh} onclick={serverRefresh.start}><Icon name="refresh-cw" /></button>
    <button onclick={actions.back}>Назад<kbd>Esc</kbd></button>
  </div>
  <div class="tools">
    <label class="serverSearch" bind:this={search}>
      <Icon name="search" />
      <Input type="search" label="Поиск сервера" placeholder="Поиск сервера" value={query}
        oninputcapture={event => apply(event.currentTarget.value, slotsOnly, favoritesOnly)} />
    </label>
    <Tabs label="Сортировка серверов" options={sortOptions} value={model.order}
      change={key => {
        if (key === 'favorites' || key === 'online' || key === 'ping') actions.sort(key)
      }} />
    <button class="availableSlots" aria-pressed={slotsOnly}
      onclick={() => apply(query, !slotsOnly, favoritesOnly)}>
      <Icon name="circle-check" />Есть места
    </button>
    <button id="favorites" class={{active: favoritesOnly}} aria-pressed={favoritesOnly}
      onclick={() => apply(query, slotsOnly, !favoritesOnly)}>
      <Icon name="star" />Избранное
    </button>
  </div>
  <div bind:this={table} class={['serverTable', { withPing: model.ping, withTrend }]}>
    <div class="serverColumns" hidden={!filtered.length}>
      <span>Сервер</span><span>Онлайн</span><span>Свободно</span>
      {#if withTrend}<span>За 15 мин</span>{/if}
      {#if model.ping}<span>Пинг</span>{/if}
      <span>Действия</span>
    </div>
    <div>
      {#each filtered as row (row.server.id)}
        <ServerRow {row} {actions} {withTrend} />
      {:else}
        <div class="serverEmpty">
          <span role="status">{$serverRefresh ? 'Обновляем список…' : emptyMessage(model, { query, slotsOnly, favoritesOnly })}</span>
          {#if list.length}
            <button onclick={reset}>Сбросить фильтры</button>
          {/if}
          {#if unavailable && !model.loading}
            <button onclick={serverRefresh.start} aria-disabled={$serverRefresh}>Повторить</button>
          {/if}
        </div>
      {/each}
    </div>
  </div>
</section>
