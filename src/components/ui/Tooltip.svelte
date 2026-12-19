<script lang="ts">
  // The target supplies a persistent accessible name even when this visual hint is hidden.
  let { text }: { text: string } = $props()
</script>

<span class="uiTooltip" aria-hidden="true">{text}</span>
