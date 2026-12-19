<script lang="ts">
  import type { Snippet } from 'svelte'
  let { text, children }: { text: string; children?: Snippet } = $props()
</script>

<div class="uiMessage uiEmpty" role="status">
  <small>{text}</small>
  {@render children?.()}
</div>
