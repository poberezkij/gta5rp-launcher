<script lang="ts">
  import { flushSync, onMount } from 'svelte'
  import { documents, readDocument, type DocumentId } from './index'

  let { initial, close }: { initial: DocumentId; close: () => void } = $props()
  const keys = Object.keys(documents) as DocumentId[]
  let selected = $state<DocumentId>()
  let content = $state('')
  let failed = $state(false)
  let page: HTMLDivElement
  let request: AbortController | undefined

  async function load(key: DocumentId) {
    request?.abort()
    request = new AbortController()
    const { signal } = request
    selected = key
    failed = false
    content = ''
    try {
      const text = await readDocument(key, signal)
      if (!signal.aborted) {
        content = text
        page.scrollTop = 0
      }
    } catch {
      if (!signal.aborted) failed = true
    }
  }

  onMount(() => {
    void load(initial)
    return () => request?.abort()
  })
</script>

<div class="legalTabs">
  {#each keys as key}
    <button data-key={key} aria-pressed={selected === key} onclick={() => flushSync(() => { void load(key) })}>
      {documents[key]}
    </button>
  {/each}
</div>
<!-- Let keyboard users scroll the document without moving focus out of the dialog. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="legalText" role="region" aria-label="Текст документа" tabindex="0" aria-live="polite" bind:this={page}>
  {#if failed}
    Не удалось прочитать документ. Восстановите установку.
  {:else if !content}
    Загрузка документа…
  {:else if selected === 'licenses'}
    <pre>{content}</pre>
  {:else}
    {#each content.split('\n\n') as block}
      {const [title, ...lines] = $derived(block.split('\n'))}
      <section><h3>{title}</h3><p>{lines.join('\n')}</p></section>
    {/each}
  {/if}
</div>
<div class="legalActions"><button class="legalPlain" onclick={close}>Назад</button></div>
