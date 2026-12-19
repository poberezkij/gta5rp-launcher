<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements'
  type Props = Omit<HTMLInputAttributes, 'type' | 'aria-label'> & {
    label: string
    type?: 'text' | 'search' | 'number'
  }
  let { label, type = 'text', class: classes, ...props }: Props = $props()
</script>

<input {...props} {type} aria-label={label} class={['uiInput', classes]} />
