<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { SvelteMap } from 'svelte/reactivity'
  import { Icon } from '../../components/ui'
  import {
    changeIcon, entrySummary, groupPatch, splitNumbers, type ArchiveModel, type Entry,
  } from './archive'

  let { model, item, first, replies }: {
    model: ArchiveModel
    item: Entry
    first: boolean
    replies: SvelteMap<string, string[]>
  } = $props()
  const key = $derived('tag' in item ? item.tag : item.id)
  const summary = $derived(entrySummary(item))
  const notes = $derived(summary.notes)
  let expanded = $state(untrack(() => model.isOpen(key, first)))
  // Keep the body on collapse for the native details transition, until this row unmounts.
  let showNotes = $state(untrack(() => expanded))
  const lines = $derived('id' in item && expanded ? replies.get(key) ?? item.lines ?? model.lines(key) : undefined)
  const patch = $derived(lines && groupPatch(key, lines))
  const count = $derived(patch?.count ?? notes?.count)
  function load() {
    if (expanded && !notes && !lines) model.request(key)
  }
  if (untrack(() => expanded && !notes && !lines)) onMount(load)
  function toggle(event: Event & {currentTarget: HTMLDetailsElement}) {
    if (!event.currentTarget.isConnected) return
    expanded = event.currentTarget.open
    if (expanded && notes) showNotes = true
    model.toggle(key, expanded)
    load()
  }
</script>

<div class="entry">
  <time>{summary.date}</time>
  <details open={expanded} ontoggle={toggle}>
    <summary>
      <div class="flags">
        <b>{'tag' in item ? item.tag : item.date.slice(5, 10).split('-').reverse().join('.')}</b>
        {#if 'id' in item}
          <span class="kind">{item.lines ? 'Dev Blog' : 'Новость'}</span>
        {:else if item.tag === 'v' + model.version}
          <span>Установлена</span>
        {/if}
        <small>{count ? count + ' изм.' : ''}</small><Icon name="chevron-down" />
      </div>
      <h3>{summary.title}</h3>
      {#if summary.preview !== undefined}<small class="previewPatch">{summary.preview}</small>{/if}
      {#if notes?.first}<small>{notes.first}</small>{/if}
      {#if patch?.intro}<small>{patch.intro}</small>{/if}
      {#if patch && !patch.blog && patch.topics.length}
        <div class="tags">{#each patch.topics as topic}<span>{topic.title}</span>{/each}</div>
      {/if}
    </summary>
    {#if notes && showNotes}
      {#if notes.count}
        <div class="changes">
          {#each Object.entries(notes.groups) as [label, rows]}
            <div data-type={changeIcon(label)}>
              <b><Icon name={changeIcon(label)} />{label}<small>{rows.length}</small></b>
              {#each rows as row}<p>{row}</p>{/each}
            </div>
          {/each}
        </div>
      {:else}
        <p>{notes.rest || 'Описание доступно на GitHub.'}</p>
      {/if}
    {:else if !notes}
      <div class="patch" id={'excerpt' + key}>
        {#if patch}
          {#if patch.topics.length}
            <div class={['topicGrid', { single: patch.topics.length === 1 }]}>
              {#each patch.columns as column}
                <div>
                  {#each column as topic}
                    <div class="topic">
                      {#if !patch.blog || patch.topics.length > 1}
                        <b><Icon name={topic.icon} />{topic.title}<small>{topic.items.length}</small></b>
                      {/if}
                      {#each topic.items as line}
                        <p>{#each splitNumbers(line) as part, index}{#if index % 2}<mark>{part}</mark>{:else}{part}{/if}{/each}</p>
                      {/each}
                    </div>
                  {/each}
                </div>
              {/each}
            </div>
          {:else if patch.rest}
            <p>{patch.rest}</p>
          {/if}
          <button class="source" onclick={() => model.open(key)}>
            {patch.blog ? 'Открыть в Dev Blog' : 'Открыть на GTA5RP'}<Icon name="external-link" />
          </button>
        {:else}
          Загружаем изменения…
        {/if}
      </div>
    {/if}
  </details>
</div>
