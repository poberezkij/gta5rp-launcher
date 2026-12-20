<script lang="ts">
  import { watchSnow, weather } from './snow'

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
  <div class="snow" aria-hidden="true" {@attach observe}>
    {#if !$weather.still}<canvas width="0" height="0" {@attach release}></canvas>{/if}
    <canvas width="0" height="0" {@attach release}></canvas>
  </div>
{/if}
