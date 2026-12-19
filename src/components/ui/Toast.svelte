<script lang="ts">
  import { onDestroy } from 'svelte'
  import Icon from './Icon.svelte'

  let message = $state('')
  let element: HTMLOutputElement
  let timer: ReturnType<typeof setTimeout> | undefined

  export function show(text: string) {
    clearTimeout(timer)
    message = text
    element.hidden = false
    timer = setTimeout(() => { element.hidden = true }, 4500)
  }
  onDestroy(() => clearTimeout(timer))
</script>

<output class="uiToast" bind:this={element} aria-live="polite" aria-atomic="true" hidden>
  <Icon name="info" /><span>{message}</span>
</output>
