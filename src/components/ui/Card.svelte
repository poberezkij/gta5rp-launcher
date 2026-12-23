<script lang="ts">
  import type { Snippet } from 'svelte'
  import Icon from './Icon.svelte'
  let { title, icon, class: classes, actions, children }: {
    title: string
    icon?: string
    class?: string
    actions?: Snippet
    children: Snippet
  } = $props()
  const id = $props.id()
</script>

<section class={['uiCard', classes]} aria-labelledby={id}>
  <div class="uiCardHead">
    {#if icon}<Icon name={icon} />{/if}
    <h2 {id}>{title}</h2>
    {@render actions?.()}
  </div>
  {@render children()}
</section>
