<script lang="ts">
  import { nextChoice, type Choice } from './choices'
  import Select from './Select.svelte'

  // Panel tabs activate on focus movement. Preference groups require explicit selection.
  let { label, options, value, change, panelPrefix, compact = false }: {
    label: string
    options: Choice[]
    value: string
    change: (id: string) => void
    panelPrefix?: string
    compact?: boolean
  } = $props()
  let group: HTMLDivElement

  function keydown(event: KeyboardEvent, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const next = nextChoice(options, index, event.key)
    if (next === undefined) return
    event.preventDefault()
    const option = options[next]
    group.querySelectorAll('button')[next]?.focus({ preventScroll: true })
    if (panelPrefix && option && value !== option.id) change(option.id)
  }
</script>

<div class={['segments', 'uiTabs', { compact }]} bind:this={group}
  role={panelPrefix ? 'tablist' : 'group'} aria-label={label}>
  {#each options as option, i (option.id)}
    <button type="button" class={{ chosen: option.id === value }} disabled={option.disabled}
      role={panelPrefix ? 'tab' : undefined}
      aria-selected={panelPrefix ? option.id === value : undefined}
      aria-pressed={panelPrefix ? undefined : option.id === value}
      id={panelPrefix ? panelPrefix + '-tab-' + option.id : undefined}
      aria-controls={panelPrefix ? panelPrefix + '-' + option.id : undefined}
      tabindex={panelPrefix && option.id !== value ? -1 : 0}
      onkeydown={event => keydown(event, i)}
      onclick={() => { if (value !== option.id) change(option.id) }}>
      {option.label}
    </button>
  {/each}
</div>
{#if compact}
  <Select {label} {options} {value} {change} />
{/if}
