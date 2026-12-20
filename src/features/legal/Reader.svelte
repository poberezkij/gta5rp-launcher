<script lang="ts">
  import { flushSync, onMount } from 'svelte'
  import { documents, readDocument, type DocumentId } from './documents'
  import { nextChoice } from '../../components/ui/choices'

  let { initial, close }: { initial: DocumentId; close: () => void } = $props()
  const keys = Object.keys(documents) as DocumentId[]
  const options = keys.map(id => ({ id, label: documents[id] }))
  function navigate(event: KeyboardEvent, key: DocumentId) {
    const next = nextChoice(options, keys.indexOf(key), event.key)
    if (next === undefined) return
    const target = (event.currentTarget as HTMLButtonElement).parentElement?.querySelectorAll('button')[next]
    if (!target) return
    event.preventDefault()
    event.stopPropagation()
    target.focus()
    target.click()
  }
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

<div class="legalTabs" role="group" aria-label="Документы">
  {#each keys as key}
    <button data-key={key} onkeydown={e => navigate(e, key)} aria-pressed={selected === key} onclick={() => flushSync(() => { void load(key) })}>
      {documents[key]}
    </button>
  {/each}
</div>
<!-- Let keyboard users scroll the document without moving focus out of the dialog. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="legalText" role="region" aria-label={documents[selected ?? initial]} tabindex="0" aria-busy={!failed && !content} bind:this={page}>
  {#if failed}
    <p class="legalError" role="alert">Не удалось прочитать документ. Если ошибка повторится, восстановите установку.</p>
    <button class="legalPlain" onclick={() => { page.focus(); void load(selected ?? initial) }}>Повторить</button>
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
