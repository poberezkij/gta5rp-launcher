<script lang="ts">
  import type { Snippet } from 'svelte'
  import IconButton from './IconButton.svelte'

  let { title, titleId, closeId, children }: {
    title: string; titleId?: string; closeId?: string; children: Snippet
  } = $props()
  const id = $props.id()
  let element: HTMLDialogElement
  export function show() { if (!element.open) element.showModal() }
  export function close() { element.close() }
</script>

<dialog bind:this={element} class="uiModal" aria-labelledby={titleId ?? id}>
  <div class="line">
    <h2 id={titleId ?? id}>{title}</h2>
    <IconButton id={closeId} icon="x" label="Закрыть окно" onclick={close} />
  </div>
  {@render children()}
</dialog>
