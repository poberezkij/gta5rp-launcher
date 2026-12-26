<script lang="ts">
  import { flushSync, untrack } from 'svelte'
  import { SvelteMap } from 'svelte/reactivity'
  import { ErrorState, Icon, Skeleton, Tabs } from '../../components/ui'
  import type { ArchiveModel } from './archive'
  import { blogRefresh } from '../../app/manualRefresh'
  import ArchiveEntry from './ArchiveEntry.svelte'
  import { releaseBar } from './release'

  let { model }: { model: ArchiveModel } = $props()
  const tabs = [{ id: 'game', label: 'Игра' }, { id: 'launcher', label: 'Лаунчер' }]
  const game = $derived(model.tab === 'game')
  const updating = $derived(!game && $releaseBar?.progress != null)
  const checkBlocked = $derived(model.checking || updating)
  const items = $derived(model.items ?? [])
  let page = $state(untrack(() => model.page))
  const rows = $derived(model.archive ? items.slice(0, (page + 1) * model.pageSize) : items)
  const remaining = $derived(items.length - rows.length)
  const replies = new SvelteMap<string, string[]>()

  export function receive(id: string, lines: string[]) {
    replies.set(id, lines)
  }
  function more(event: MouseEvent & { currentTarget: HTMLButtonElement }) {
    const panel = event.currentTarget.closest('.updatesPanel')
    const firstNewRow = rows.length
    flushSync(() => {
      page++
      model.more(page)
    })
    // The last page removes the button. Put keyboard users at the start of the new entries.
    if (!event.detail) panel?.querySelectorAll('summary')[firstNewRow]?.focus()
  }
</script>

<div class="line top">
  <div><h1 class="sectionTitle">Обновления</h1><small>{model.label}</small></div>
  {#if game}
    <div class="blogTools">
      <button onclick={() => model.open('devblog')}>Dev Blog<Icon name="arrow-up-right" /></button>
      <button id="refreshBlog" class="refreshAction" aria-label="Обновить журнал" title="Обновить журнал"
        aria-busy={$blogRefresh} aria-disabled={$blogRefresh} onclick={blogRefresh.start}><Icon name="refresh-cw" /></button>
    </div>
  {:else}
    <div class="blogTools">
      <button id="checkRelease" aria-busy={model.checking} aria-disabled={checkBlocked}
        aria-label="Проверить обновления лаунчера"
        title={updating ? 'Дождитесь завершения обновления' : 'Проверить обновления лаунчера'}
        onclick={() => { if (!checkBlocked) model.check() }}>
        <Icon name="refresh-cw" /><span>{updating ? 'Обновление…' : model.checking ? 'Проверяем…' : 'Проверить'}</span>
      </button>
    </div>
  {/if}
  <Tabs label="Раздел обновлений" options={tabs} value={model.tab} change={model.select} panelPrefix="updates" />
</div>
{#each tabs as tab}
  <div class="updatesPanel" role="tabpanel" aria-labelledby={'updates-tab-' + tab.id}
    id={'updates-' + tab.id} tabindex="0" hidden={tab.id !== model.tab}>
    {#if tab.id === model.tab}
      {#if model.failed && items.length && !model.checking && !updating}
        <p>{model.failed}. Показана сохранённая история.</p>
      {/if}
      {#if !items.length}
        {#if updating}
          <p role="status">Историю можно проверить после завершения обновления.</p>
        {:else if !model.failed && (game ? !model.items : model.checking)}
          <Skeleton label="Загружаем историю…" />
        {:else}
          <ErrorState text={model.failed || (!game && !model.items ? 'История ещё не загружена' : 'Не удалось загрузить список')}
            retryId={game ? 'retryBlog' : 'retryRelease'}
            pending={game ? ($blogRefresh ? 'Обновляем журнал…' : undefined)
              : (model.checking ? 'Проверяем обновления…' : undefined)}
            retry={game ? blogRefresh.start : model.check} />
        {/if}
      {:else}
        {#if model.archive}
          <div class="archiveBar" role="group" aria-label="Год публикации">
            {#each model.years as year}
              <button aria-pressed={model.year === year} onclick={() => model.filter(year)}>
                {year || 'Все годы'}
              </button>
            {/each}
            <small aria-live="polite">{rows.length} из {items.length}</small>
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
