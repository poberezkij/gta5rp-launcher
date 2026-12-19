<script lang="ts">
  import type { Choice } from './choices'
  let { label, options, value, disabled = false, change }: {
    label: string
    options: Choice[]
    value: string
    disabled?: boolean
    change: (value: string) => void
  } = $props()
</script>

<select class="uiSelect" aria-label={label} {disabled} {value}
  onchange={event => change(event.currentTarget.value)}>
  {#each options as option (option.id)}
    <option value={option.id} disabled={option.disabled}>{option.label}</option>
  {/each}
</select>
