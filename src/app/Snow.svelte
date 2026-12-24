<script lang="ts">
  import { watchSnow, weather } from './snow'

  let { compact = false } = $props()

  // Spread the first few flakes across the whole scene even on the light preset.
  // Stagger the flight and tumble independently so they don't reset together.
  const crystals = $derived(Array.from({ length: compact ? 3 : 18 }, (_, i) => {
    const depth = (i * 0.414 + 0.8) % 1
    return {
      left: 5 + 88 * ((i * 0.618 + 0.09) % 1),
      size: (15 + depth * 17) * (compact ? 0.56 : 1),
      speed: 1.32 - depth * 0.59,
      phase: (i * 0.276 + 0.14) % 1,
      spin: 7 + Math.random() * 6,
    }
  }))
  const visible = $derived(crystals.slice(0, Math.ceil(crystals.length * $weather.density / 1.75)))

  function observe(layer: HTMLDivElement) {
    const snow = watchSnow(layer)
    $effect(() => snow.update($weather))
    return snow.destroy
  }

  function release(canvas: HTMLCanvasElement) {
    return () => { canvas.width = canvas.height = 0 }
  }
</script>

{#if $weather.active}
  <div class={['snow', { stationary: $weather.still }]} aria-hidden="true" {@attach observe}>
    {#if !$weather.still}<canvas width="0" height="0" {@attach release}></canvas>{/if}
    <canvas width="0" height="0" {@attach release}></canvas>
    {#if !$weather.still}
      {#each visible as ice}
        <span class="crystal" style:left={ice.left + '%'} style:width={ice.size + 'px'}
          style:--pace={ice.speed} style:--phase={ice.phase} style:--spin={ice.spin + 's'}></span>
      {/each}
    {/if}
  </div>
{/if}
