<script lang="ts">
  import type { Readable } from 'svelte/store'
  import type { ProfileModel } from './model'

  let { model }: { model: Readable<ProfileModel> } = $props()
  const moves = [
    { delta: -1, label: 'Поднять', icon: 'chevron-up' },
    { delta: 1, label: 'Опустить', icon: 'chevron-down' },
  ] as const

  function glyph(name: string) {
    return (node: HTMLElement) => {
      node.dataset.glyph = name
      node.replaceChildren(...$model.icon(name).childNodes)
    }
  }
  function badge(create: () => HTMLElement) {
    return (node: HTMLElement) => { node.replaceChildren(create()) }
  }
</script>

{#snippet icon(name: string)}
  <i aria-hidden="true" {@attach glyph(name)}></i>
{/snippet}

<div class="playerProfile">
  <div class="line">
    <h2>Профиль</h2>
    <button class="legalLink" onclick={$model.documents}>{@render icon('shield-check')}Документы</button>
    <button onclick={$model.cabinet}>Кабинет GTA5RP{@render icon('arrow-up-right')}</button>
  </div>
  <div class="profileGrid">
    <section class="profilePanel gamePanel">
      <div class="profileHead">
        {@render icon('gamepad-2')}<h3>Моя игра</h3>
        <button onclick={$model.openSettings}>{@render icon('settings')}Настройки</button>
      </div>
      <button class="profileServer" onclick={$model.openServers}>
        {#if $model.current}
          <span {@attach badge($model.current.badge)}></span>
        {:else}
          {@render icon('server')}
        {/if}
        <div>
          <small>Выбранный сервер</small>
          <b>{$model.current?.name || 'Выбрать сервер'}</b>
          <small>{$model.current?.online || 'Нет данных'}</small>
        </div>
        {@render icon('chevron-right')}
      </button>
      <div class="gameFact"><small>GTA V</small><b>{$model.status}</b></div>
      <div class="gameFact"><small>Издание для запуска</small><b>{$model.edition}</b></div>
      <div class="gameFact"><small>RAGE MP</small><b>{$model.rage}</b></div>
    </section>
    <section class="profilePanel favoritePanel">
      <div class="profileHead">
        {@render icon('star')}<h3>Избранное</h3>
        <button onclick={$model.openServers}>Все серверы{@render icon('chevron-right')}</button>
      </div>
      {#each $model.favorites as server, index (server.id)}
        <div class="favoriteLine">
          <button class="favoriteEntry" onclick={() => $model.select(server.id)}>
            <span {@attach badge(server.badge)}></span>
            <div><b>{server.name}</b><small>{server.online}</small></div>
            {@render icon(server.id === $model.current?.id ? 'check' : 'chevron-right')}
          </button>
          {#if $model.favorites.length > 1}
            {#each moves as move}
              <button class="moveFavorite" disabled={!$model.favorites[index + move.delta]} aria-label={move.label + ' ' + server.name}
                onclick={() => {
                  const adjacent = $model.favorites[index + move.delta]
                  if (adjacent) $model.move(server.id, adjacent.id)
                }}>
                {@render icon(move.icon)}
              </button>
            {/each}
          {/if}
        </div>
      {:else}
        <small class="emptyProfile">{$model.waiting ? 'Ждём список серверов…' :
          'Нажмите звезду рядом с сервером, чтобы он появился здесь.'}</small>
      {/each}
    </section>
  </div>
</div>
