<script lang="ts">
  import type { Readable } from 'svelte/store'
  import { serverRefresh } from '../../app/manualRefresh'
  import type { ProfileModel } from './model'
  import Skyline from '../../branding/Skyline.svelte'
  import { Button, Card, EmptyState, ErrorState, Icon, IconButton, ServerBadge, Skeleton } from '../../components/ui'

  let { model }: { model: Readable<ProfileModel> } = $props()
  const moves = [
    { delta: -1, label: 'Поднять', icon: 'chevron-up' },
    { delta: 1, label: 'Опустить', icon: 'chevron-down' },
  ] as const
</script>

<div class="playerProfile">
  <div class="line">
    <h1 class="sectionTitle">Профиль</h1>
    <Button variant="quiet" class="legalLink" onclick={$model.documents}><Icon name="shield-check" />Документы</Button>
    <Button variant="quiet" onclick={$model.cabinet}>Кабинет GTA5RP<Icon name="arrow-up-right" /></Button>
  </div>
  <div class="profileGrid">
    <Card title="Моя игра" class="profilePanel gamePanel">
      {#snippet actions()}
        <Button variant="quiet" onclick={$model.openSettings}><Icon name="settings" />Настройки</Button>
      {/snippet}
      <Button variant="row" class="profileServer" onclick={$model.openServers}>
        <Skyline />
        {#if $model.current}
          <ServerBadge name={$model.current.name} icon={$model.current.icon} />
        {:else}
          <Icon name="server" />
        {/if}
        <span class="serverIdentity">
          <small>Выбранный сервер</small>
          <b>{$model.current?.name || 'Выбрать сервер'}</b>
          <small>{$model.current?.online || 'Нет данных'}</small>
        </span>
        <Icon name="chevron-right" />
      </Button>
      <div class="gameFact"><Icon name="gamepad-2" /><small>GTA V</small><b>{$model.status}</b></div>
      <div class="gameFact"><Icon name="monitor" /><small>Издание для запуска</small><b>{$model.edition}</b></div>
      <div class="gameFact"><Icon name="rocket" /><small>RAGE MP</small><b>{$model.rage}</b></div>
    </Card>
    <Card title="Избранное" class="profilePanel favoritePanel">
      {#snippet actions()}
        <Button variant="quiet" onclick={$model.openServers}>Все серверы<Icon name="chevron-right" /></Button>
      {/snippet}
      {#each $model.favorites as server, index (server.id)}
        <div class="favoriteLine">
          <Button class="favoriteEntry" variant="row" aria-pressed={server.id === $model.current?.id} onclick={() => $model.select(server.id)}>
            <ServerBadge name={server.name} icon={server.icon} />
            <span class="serverIdentity"><b>{server.name}</b><small>{server.online}</small></span>
            <Icon name={server.id === $model.current?.id ? 'check' : 'chevron-right'} />
          </Button>
          {#if $model.favorites.length > 1}
            {#each moves as move}
              <IconButton class="moveFavorite" disabled={!$model.favorites[index + move.delta]}
                icon={move.icon} label={move.label + ' ' + server.name} hint={move.label}
                onclick={() => {
                  const adjacent = $model.favorites[index + move.delta]
                  if (adjacent) $model.move(server.id, adjacent.id)
                }} />
            {/each}
          {/if}
        </div>
      {:else}
        {#if $model.empty === 'loading'}
          <Skeleton label="Ждём список серверов…" />
        {:else if $model.empty === 'offline'}
          <ErrorState text="Не удалось обновить список серверов" retry={$model.retry}
            pending={$serverRefresh ? 'Обновляем список…' : undefined} />
        {:else}
          <EmptyState text={$model.empty === 'missing' ? 'Избранные серверы сейчас недоступны.'
            : 'Нажмите звезду рядом с сервером, чтобы он появился здесь.'} />
        {/if}
      {/each}
    </Card>
  </div>
</div>
