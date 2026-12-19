<script lang="ts">
  let { label, id, max = 100, value }: {
    label: string; id?: string; max?: number; value?: number
  } = $props()
  const total = $derived(Number.isFinite(max) && max > 0 ? max : 100)
  const current = $derived(value !== undefined && Number.isFinite(value)
    ? Math.max(0, Math.min(total, value)) : undefined)
</script>

<progress class="uiProgress" {id} aria-label={label} max={total} value={current}></progress>
