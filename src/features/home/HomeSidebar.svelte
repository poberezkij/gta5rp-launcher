<script lang="ts">
  import { Icon, ServerBadge } from '../../components/ui'
  import { num } from '../../../ui/core/format.js'
  import { sidebar } from './sidebar'
  import { paintCount } from './counter'

  function fill(node: HTMLElement, value: number) {
    const from = node.style.width
    const width = value + '%'
    node.style.width = width
    if (from && from !== width && !document.body.classList.contains('still') && !document.hidden)
      node.animate([{ width: from }, { width }], { duration: 380, easing: 'ease-out' })
  }
</script>

<div id="short">
  {#each $sidebar?.rows ?? [] as row (row.id)}
    <button class={['quick', { selected: row.selected }]} data-id={row.id}
      aria-pressed={row.selected} onclick={() => $sidebar.choose(row.id)}>
      <b>
        <ServerBadge name={row.name} icon={row.icon} />
        {#if row.favorite}<Icon name="star" />{/if}
        <span class="quickName" title={row.name}>{row.name}</span>
      </b>
      <span {@attach node => paintCount(node, row.load ? row.players : undefined, ' / ' + num(row.max))}></span>
      <div class={['track', {high: row.load && row.load.level !== 'good'}]}>
        <i {@attach node => fill(node, row.load?.percent ?? 0)}></i>
      </div>
    </button>
  {/each}
</div>
