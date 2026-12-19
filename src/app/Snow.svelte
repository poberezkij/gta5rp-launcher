<script lang="ts">
  import { watchSnow, weather } from './snow'
</script>

{#if $weather.active}
  <div class="snow" aria-hidden="true" {@attach layer => watchSnow(layer, $weather.density)}>
    <canvas></canvas><canvas></canvas>
  </div>
{/if}
