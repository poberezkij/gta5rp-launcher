<script lang="ts">
  import { Icon, ServerBadge } from '../../components/ui'
  import { num } from '../../core/format.ts'
  import { sidebar } from './sidebar'
  import { animateCounts, paintCount } from './counter'

  let { status }: { status: string } = $props()

  function fill(node: HTMLElement, value: number) {
    const from = node.style.transform
    const to = 'scaleX(' + value / 100 + ')'
    if (from === to) return
    node.style.transform = to
    if (!from || !animateCounts()) return
    const animation = node.animate([{ transform: from }, { transform: to }], { duration: 380, easing: 'ease-out' })
    return () => animation.cancel()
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
      <span {@attach node => paintCount(node, row.load ? row.players : undefined, ' / ' + num(row.max), row.previous)}></span>
      <div class={['track', {high: row.load && row.load.level !== 'good'}]}>
        <i style="width:100%;transform-origin:left center" {@attach node => fill(node, row.load?.percent ?? 0)}></i>
      </div>
    </button>
  {:else}
    <span class="serverSummaryStatus" role="status">{status}</span>
  {/each}
</div>
