<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements'

  type Props = HTMLButtonAttributes & {
    variant?: 'secondary' | 'primary' | 'quiet' | 'row'
    busy?: boolean
  }
  let {
    variant = 'secondary', class: classes, type = 'button',
    busy = false, disabled, children, ...attributes
  }: Props = $props()
</script>

<button {...attributes} {type} class={['uiButton', classes]} data-variant={variant}
  disabled={disabled || busy} aria-busy={busy || undefined}>
  {@render children?.()}
</button>
