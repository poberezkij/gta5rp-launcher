<script lang="ts">
  import { flushSync, untrack } from 'svelte'
  import { Button, Icon } from '../../components/ui'
  import type { ThemeModel } from './model'

  let { theme }: { theme: ThemeModel } = $props()
  let selected = $state(untrack(() => theme.skin))
  function choose(id: string) {
    if (selected !== id) flushSync(() => { selected = theme.select(id) })
  }
</script>

{#if theme.safeMode}
  <div class="pref">
    <b>Безопасный запуск</b>
    <Button onclick={theme.restore}>Вернуть сохранённое оформление</Button>
  </div>
{:else}
  <div class="themeEditor">
    <b>Тема оформления</b>
    <div class="themes" role="group" aria-label="Тема оформления">
      {#each theme.presets as { id, name, colors } (id)}
        <button type="button" data-skin={id} aria-pressed={selected === id} onclick={() => choose(id)}>
          <span class="themeSample" aria-hidden="true"
            style:--mini-accent={colors.accent} style:--mini-bg={colors.bg}
            style:--mini-surface={colors.surface} style:--mini-text={colors.text}
            style:--mini-line={colors.line} style:--mini-side={colors.side} style:--mini-hint={colors.hint}>
            <span class="sampleMenu"><Icon name="house" /><Icon name="server" /><Icon name="newspaper" /></span>
            <span class="sampleBanner"><span></span><span></span><span></span></span>
            <span class="sampleList"><span></span><span></span><span></span></span>
            <span class="sampleFooter"></span>
          </span>
          <span class="themeCaption">{name}<Icon name="check" /></span>
        </button>
      {/each}
    </div>
  </div>
{/if}
