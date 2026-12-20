<script lang="ts">
  const steps = 32
</script>

<div class="paletteLight" aria-hidden="true">
  {#each Array(steps) as _, i (i)}
    {const y = $derived((i + 0.5) / steps)}
    {const edge = $derived(Math.sqrt(1 - ((y - 0.5) / 1.15) ** 2) - 0.75)}
    <span style:left={edge * 100 - ((i * 17) % 13) * 0.82 + 'vw'}
      style:top={y * 100 + '%'} style:animation-delay={-((i * 137) % 410) + 'ms'}></span>
  {/each}
</div>
