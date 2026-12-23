<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements'
  import Button from './Button.svelte'
  import Icon from './Icon.svelte'
  import Tooltip from './Tooltip.svelte'

  type Props = Omit<HTMLButtonAttributes, 'children' | 'aria-label'> & {
    label: string
    icon: string
    hint?: string
  }
  let { label, icon, hint, class: classes, ...button }: Props = $props()
  let hover = $state(false)
  let focus = $state(false)
  let dismissed = $state(false)
  const open = $derived(Boolean(hint && !dismissed && !button.disabled && (hover || focus)))
  function keydown(event: KeyboardEvent & {currentTarget: HTMLButtonElement}) {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      dismissed = true
    } else button.onkeydown?.(event)
  }
</script>

<Button {...button} variant="quiet" class={['uiIconButton', classes]} aria-label={label} title={button.title ?? (hint ? undefined : label)}
  onpointerenter={() => { hover = true; dismissed = false }}
  onpointerleave={() => { hover = false }}
  onfocus={() => { focus = true; dismissed = false }}
  onblur={() => { focus = false }}
  onkeydown={keydown}>
  <Icon name={icon} />
  {#if hint && open}<Tooltip text={hint} />{/if}
</Button>
