<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { SvelteMap } from 'svelte/reactivity'
  import { Icon } from '../../components/ui'
  import {
    changeIcon, entrySummary, groupPatch, releaseChanges, splitNumbers, type ArchiveModel, type Entry,
  } from './archive'

  let { model, item, first, replies }: {
    model: ArchiveModel
    item: Entry
    first: boolean
    replies: SvelteMap<string, string[]>
  } = $props()
  const key = $derived('tag' in item ? item.tag : item.id)
  const summary = $derived(entrySummary(item))
  const preview = $derived(summary.notes)
  let expanded = $state(untrack(() => model.isOpen(key, first)))
  let showNotes = $state(untrack(() => expanded && !!preview))
  const notes = $derived(showNotes && 'tag' in item ? releaseChanges(item.body) : undefined)
  const revision = $derived('id' in item ? item.bodyRevision : undefined)
  let body = $state.raw<string[] | undefined>()
  let failed = $state(false)
  let retry = $state(0)
  let heading: HTMLElement
  $effect(() => {
    body = undefined
    failed = false
    if (!expanded || !revision) return
    // Release closed bodies and ignore replies from an earlier row or revision.
    let active = true
    void retry
    void model.readBody(key, revision).then(value => {
      if (active) body = value
    }, () => {
      if (active) failed = true
    })
    return () => { active = false }
  })
  const lines = $derived('id' in item && expanded
    ? revision ? body : replies.get(key) ?? item.lines ?? model.lines(key)
    : undefined)
  const patch = $derived(lines && groupPatch(key, lines))
  const count = $derived(patch?.count ?? preview?.count)
  function load() {
    if (expanded && !revision && !preview && !lines) model.request(key)
  }
  if (untrack(() => expanded && !revision && !preview && !lines)) onMount(load)
  function toggle(event: Event & {currentTarget: HTMLDetailsElement}) {
    if (!event.currentTarget.isConnected) return
    expanded = event.currentTarget.open
    if (preview) {
      if (expanded) showNotes = true
      else {
        // Keep the body only through the native ::details-content transition.
        const panel = event.currentTarget
        const transitions = panel.getAnimations()
        if (!transitions.length) showNotes = false
        else void Promise.allSettled(transitions.map(animation => animation.finished)).then(() => {
          if (!panel.open) showNotes = false
        })
      }
    }
    model.toggle(key, expanded)
    load()
  }
</script>

<div class="entry">
  <time>{summary.date}</time>
  <details open={expanded} ontoggle={toggle}>
    <summary bind:this={heading}>
      <div class="flags">
        <b>{'tag' in item ? item.tag : item.date.slice(5, 10).split('-').reverse().join('.')}</b>
        {#if 'id' in item}
          <span class="kind">{item.lines ? 'Dev Blog' : 'Новость'}</span>
        {:else if item.tag === 'v' + model.version}
          <span>Установлена</span>
        {/if}
        <small>{count ? count + ' изм.' : ''}</small><Icon name="chevron-down" />
      </div>
      <h2>{summary.title}</h2>
      {#if summary.preview !== undefined}<small class="previewPatch">{summary.preview}</small>{/if}
      {#if preview?.first}<small>{preview.first}</small>{/if}
      {#if patch?.intro}<small>{patch.intro}</small>{/if}
      {#if patch && !patch.blog && patch.topics.length}
        <div class="tags">{#each patch.topics as topic}<span>{topic.title}</span>{/each}</div>
      {/if}
    </summary>
    {#if notes}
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
    {:else if !preview}
      <div class="patch" id={'excerpt' + key}>
        {#if patch}
          {#if patch.rest}<p>{patch.rest}</p>{/if}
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
          {/if}
          <button class="source" onclick={() => model.open(key)}>
            {patch.blog ? 'Открыть в Dev Blog' : 'Открыть на GTA5RP'}<Icon name="external-link" />
          </button>
        {:else if expanded && failed}
          <p role="status">Не удалось открыть запись. Проверьте обновления журнала.</p>
          <button class="source" onclick={() => { heading.focus(); retry++ }}>Повторить</button>
        {:else if expanded}
          Загружаем изменения…
        {/if}
      </div>
    {/if}
  </details>
</div>
