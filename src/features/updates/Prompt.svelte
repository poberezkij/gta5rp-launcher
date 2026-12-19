<script lang="ts">
  import { Icon } from '../../components/ui'
  import type { ReleasePrompt } from './release'
  let { model }: { model: ReleasePrompt } = $props()
  let expanded = $state(false)
  const lines = $derived(Object.values(model.groups).flat())
  const highlights = $derived(Object.values(model.groups).flatMap(group => group[0] ? [group[0]] : []).slice(0, 3))
  const note = $derived(model.isDeferred
    ? 'Установим после выхода из GTA V и RAGE MP. Оставьте лаунчер открытым.'
    : model.launching
    ? 'Можно скачать обновление сейчас. Установим после выхода из игры, чтобы не прервать запуск.'
    : model.running
    ? 'Лаунчер перезапустится. Игра останется открытой.'
    : 'После установки лаунчер перезапустится.')
</script>

{#if model.offered}
  <div class="versionPath">
    <span>{model.installed}</span><Icon name="arrow-right" /><strong>{model.offered}</strong>
    <span class="verifiedRelease"><Icon name="shield-check" />Подпись проверена</span>
  </div>
  {#if highlights.length}
    <ul hidden={expanded}>{#each highlights as line}<li>{line}</li>{/each}</ul>
  {:else if model.intro}<p>{model.intro}</p>{/if}
  {#if lines.length > highlights.length}
    <details class="allChanges" bind:open={expanded}>
      <summary>Все изменения</summary>
      {#each Object.entries(model.groups) as [heading, group]}
        {#if group.length}
          <b>{heading}</b>
          <ul>{#each group as line}<li>{line}</li>{/each}</ul>
        {/if}
      {/each}
    </details>
  {/if}
  <small>{note}</small>
  <div class="releaseActions">
    {#if model.isDeferred}
      <button onclick={model.cancel}>Отменить отложенное</button>
    {:else}
      <button onclick={model.close}>Позже</button>
      {#if model.canDefer}<button class="afterGame" onclick={model.defer}>После игры</button>{/if}
    {/if}
    {#if !(model.launching && model.held)}
      <button class="installRelease" onclick={model.install}>
        <Icon name="download" />
        {model.launching ? 'Скачать' : model.isDeferred ? 'Обновить сейчас' : 'Обновить'}
        {#if model.size && model.size > 0}
          <span>{(model.size / 1048576).toLocaleString('ru', { maximumFractionDigits: 1 })} МБ</span>
        {/if}
      </button>
    {/if}
  </div>
{:else}
  <p>{model.intro}</p>
  <ul>{#each lines as line}<li>{line}</li>{/each}</ul>
  <div class="releaseActions">
    <button class="installRelease" onclick={model.close}>Понятно</button>
  </div>
{/if}
