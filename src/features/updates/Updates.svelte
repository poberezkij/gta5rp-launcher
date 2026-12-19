<script lang="ts">
  import { flushSync, untrack } from 'svelte'
  import { SvelteMap } from 'svelte/reactivity'
  import { ErrorState, Icon, Skeleton, Tabs } from '../../components/ui'
  import type { ArchiveModel } from './archive'
  import ArchiveEntry from './ArchiveEntry.svelte'

  let { model }: { model: ArchiveModel } = $props()
  const tabs = [{ id: 'game', label: 'Игра' }, { id: 'launcher', label: 'Лаунчер' }]
  const game = $derived(model.tab === 'game')
  const items = $derived(model.items ?? [])
  const years = $derived(model.archive ? ['', ...new Set(items.map(item => item.date.slice(0, 4)))] : [])
  const filtered = $derived(model.archive && model.year ? items.filter(item => item.date.startsWith(model.year)) : items)
  let page = $state(untrack(() => model.page))
  const rows = $derived(model.archive ? filtered.slice(0, (page + 1) * model.pageSize) : items)
  const remaining = $derived(filtered.length - rows.length)
  const replies = new SvelteMap<string, string[]>()

  export function receive(id: string, lines: string[]) {
    replies.set(id, lines)
  }
  function more() {
    flushSync(() => {
      page++
      model.more(page)
    })
  }
</script>

<div class="line top">
  <div><h2>Обновления</h2><small>{model.label}</small></div>
  {#if game}
    <div class="blogTools">
      <button onclick={() => model.open('devblog')}>Dev Blog<Icon name="arrow-up-right" /></button>
      <button aria-label="Обновить журнал" onclick={() => model.open('devRefresh')}><Icon name="refresh-cw" /></button>
    </div>
  {/if}
  <Tabs label="Раздел обновлений" options={tabs} value={model.tab} change={model.select} panelPrefix="updates" />
</div>
{#each tabs as tab}
  <div class="updatesPanel" role="tabpanel" aria-labelledby={'updates-tab-' + tab.id}
    id={'updates-' + tab.id} tabindex="0" hidden={tab.id !== model.tab}>
    {#if tab.id === model.tab}
      {#if model.failed && items.length}
        <p>{model.failed}. Показана сохранённая история.</p>
      {/if}
      {#if !items.length}
        {#if !model.items && !model.failed}
          <Skeleton label="Загружаем историю…" />
        {:else}
          <ErrorState text={model.failed || 'Не удалось загрузить список'}
            retry={() => model.open(game ? 'devRefresh' : 'history')} />
        {/if}
      {:else}
        {#if model.archive}
          <div class="archiveBar" role="group" aria-label="Год публикации">
            {#each years as year}
              <button aria-pressed={model.year === year} onclick={() => model.filter(year)}>
                {year || 'Все годы'}
              </button>
            {/each}
            <small aria-live="polite">{rows.length} из {filtered.length}</small>
          </div>
        {/if}
        {#each rows as item, i}
          <ArchiveEntry {model} {item} first={i === 0} {replies} />
        {/each}
        {#if remaining > 0}
          <button class="archiveMore" onclick={more}>
            <span>Показать ещё {Math.min(model.pageSize, remaining)}</span><Icon name="chevron-down" />
          </button>
        {/if}
      {/if}
    {/if}
  </div>
{/each}
