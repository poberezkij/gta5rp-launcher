<script lang="ts">
  import { Button, Icon, Switch, Tabs } from '../../components/ui'
  import type { Control } from './model'

  let { label, control }: { label: string; control: Control } = $props()
</script>

{#if control.kind === 'button'}
  <Button class={control.className} aria-label={control.text + ' · ' + label}
    disabled={control.disabled} onclick={control.click}>
    {#if control.icon}<Icon name={control.icon} />{/if}{control.text}{#if control.arrow}<Icon name="arrow-up-right" />{/if}
  </Button>
{:else if control.kind === 'switch'}
  <Switch {label} checked={control.checked} change={control.change} />
{:else}
  <Tabs {label} options={control.options} value={control.value}
    compact={control.options.length >= 3} change={control.change} />
{/if}
