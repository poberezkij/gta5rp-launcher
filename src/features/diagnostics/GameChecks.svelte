<script lang="ts">
  import { Button, Icon } from '../../components/ui'
  import { gameReport, type ComponentRow } from './game'
  import type { DialogModel } from './model'

  let { view }: { view: Extract<DialogModel, { kind: 'game' }> } = $props()
  const report = $derived(gameReport(view.report))
</script>

{#snippet component(row: ComponentRow)}
  {const target = $derived(row.target)}
  <div class="serviceRow" data-ok={row.ok}>
    <Icon name={row.ok === undefined ? 'info' : row.ok ? 'check' : 'circle-alert'} />
    <div><b>{row.name}</b><small>{row.detail}</small></div>
    {#if target}
      <Button aria-label={'Указать путь к ' + row.name} onclick={() => view.select(target)}>Указать</Button>
    {/if}
  </div>
{/snippet}

<div class="serviceList pathChecks" id="pathChecks">
  <p role="status">{report.text}</p>
  {#each report.checks as row (row.name)}{@render component(row)}{/each}
  <details open={report.attention}>
    <summary>Игровые магазины<Icon name="chevron-down" /></summary>
    {#each report.clients as row (row.name)}{@render component(row)}{/each}
  </details>
  <div class="actions">
    <Button onclick={view.retry}><Icon name="refresh-cw" />Проверить ещё раз</Button>
    <Button onclick={view.close}>Готово</Button>
  </div>
</div>

<style>
  details { padding: 0; border: 0; background: transparent }
  summary, .actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap }
  summary { justify-content: space-between; padding: 10px 14px; font-weight: 600 }
  details[open] summary :global(i) { transform: rotate(180deg) }
  details .serviceRow { margin-top: 6px }
  .actions { justify-content: flex-end; margin-top: 6px }
</style>
