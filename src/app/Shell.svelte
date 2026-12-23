<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import { Icon, Modal, Progress, ServerBadge, Toast } from '../components/ui'
  import LaunchBar from '../features/launch/LaunchBar.svelte'
  import ReleaseControls from '../features/updates/ReleaseControls.svelte'
  import NoticesPanel from '../features/notifications/NoticesPanel.svelte'
  import type { Notices } from '../features/notifications/model'
  import HomeSidebar from '../features/home/HomeSidebar.svelte'
  import Latest from '../features/home/Latest.svelte'
  import { paintCount } from '../features/home/counter'
  import Snow from './Snow.svelte'
  import { observeWeather } from './snow'
  import QuickSearch from './QuickSearch.svelte'
  import Community from './Community.svelte'
  import { pages, links, buttons, type Frame, type ShellActions } from './frame'
  import { observeDialogs } from './dialog'
  import Logo from '../branding/Logo.svelte'
  import Skyline from '../branding/Skyline.svelte'
  import { launcherTitle } from '../domain/identity.ts'

  let boot = $state.raw({ step: 0, label: 'Подготовка лаунчера' })
  export function bootProgress(step: number, label: string) { boot = { step, label } }
  let toast: Toast
  let actions = $state.raw<ShellActions>()
  let frame = $state.raw<Frame>()
  let messages = $state.raw<Notices>()
  let searching = $state(false)
  let refreshing = $state(false)
  const current = $derived(frame?.page ?? 'home')
  export function notify(message: string) { toast.show(message) }
  export function bind(value: ShellActions) { actions = value }
  export function update(value: Frame) { frame = value }
  let refreshTimer: ReturnType<typeof setTimeout> | undefined
  export function finishRefresh() {
    clearTimeout(refreshTimer)
    refreshing = false
  }
  function refresh() {
    if (refreshing || !actions) return
    refreshing = true
    refreshTimer = setTimeout(() => {
      finishRefresh()
      notify('Не удалось обновить список серверов. Повторите попытку.')
    }, 30_000)
    actions.refresh()
  }
  onDestroy(() => clearTimeout(refreshTimer))
  export function notices(value: Notices) { messages = value }

  onMount(observeDialogs)
  onMount(observeWeather)
  function go(id: Frame['page'], keyboard: boolean) {
    actions?.navigate(id)
    if (keyboard) document.getElementById('content')?.focus({ preventScroll: true })
  }
  function openSearch() {
    if (!actions || searching || !document.getElementById('intro')?.hidden || document.querySelector('dialog[open]')) return
    searching = true
  }
  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented) return
    if (event.ctrlKey && !event.altKey && !event.shiftKey && event.code === 'KeyK') {
      event.preventDefault()
      if (!event.repeat) openSearch()
    }
    if (event.key === 'Escape' && !document.querySelector('dialog[open]')) actions?.escape()
    if (event.altKey && event.key === 'F4') actions?.altF4(event)
  }
</script>

<svelte:head><title>{launcherTitle}</title></svelte:head>
<svelte:window onkeydown={keydown} />
<div id="intro">
  <div class="curtain"><Skyline /></div><div id="introLogo"></div>
  <div class="boot">
    <Progress id="bootProgress" label="Загрузка" max={4} value={boot.step} />
    <span id="bootLabel">{boot.label}</span>
  </div>
</div>
<aside>
  <Logo sidebar />
  <span class="railTitle" aria-hidden="true">Навигация</span>
  <nav aria-label="Разделы лаунчера">
    {#each pages as [id, glyph, name]}
      <button {id} class={{ active: id === current }} aria-current={id === current ? 'page' : undefined}
        onclick={event => go(id, event.detail === 0)}><Icon name={glyph} />{name}</button>
    {/each}
  </nav>
  <div class="links">
    <span class="railTitle" aria-hidden="true">Сервисы</span>
    {#each links as [key, glyph, text]}
      <button data-go={key} onclick={() => actions?.post(key)}><Icon name={glyph} />{text}<Icon name="external-link" /></button>
    {/each}
  </div>
  <div class="railCity"><Skyline /></div>
  <Community {actions} />
  <button id="settings" class={{active: current === 'settings'}} aria-current={current === 'settings' ? 'page' : undefined}
    onclick={event => go('settings', event.detail === 0)}><Icon name="settings" />Настройки</button>
  <Snow />
</aside>
<header>
  <span id="status" title={frame?.title} class={{on:frame?.hasData}}
    {@attach node => paintCount(node, refreshing ? undefined : frame?.total, ' онлайн', refreshing ? 'Обновляем…' : frame?.status ?? 'Получаем данные…')}></span>
  {#if actions}
    <button id="quickSearch" title="Быстрый переход (Ctrl+K)" aria-label="Раздел или сервер"
      aria-haspopup="dialog" aria-keyshortcuts="Control+k" onclick={openSearch}>
      <Icon name="search" /><span>Раздел или сервер</span><kbd aria-hidden="true">Ctrl K</kbd>
    </button>
  {/if}
  <ReleaseControls />
  <NoticesPanel {messages} refresh={() => actions?.noticeCount()} />
  {#each buttons as [key, glyph, label]}
    <button data-go={key} aria-label={label} title={label} onclick={() => actions?.post(key)}><Icon name={glyph} /></button>
  {/each}
</header>
<main class={{wide: current !== 'home'}}>
  <section id="content" tabindex="-1" aria-labelledby={current}></section>
  <section class="summary">
    <div class="line"><h2><button class="openServers" aria-label="Все серверы" onclick={event => go('servers', event.detail === 0)}>Серверы<Icon name="chevron-right" /></button></h2>
      <small id="serverTime" title={frame?.lastSuccess} class={{lost:frame?.offline}}>{frame?.checkedAt ?? ''}</small>
      <button id="refresh" aria-label="Обновить список" aria-busy={refreshing} aria-disabled={refreshing} onclick={refresh}>
        <Icon name="refresh-cw" />
      </button>
    </div>
    <HomeSidebar />
  </section>
  <Latest />
  <div class="social">
    <button data-go="discord" onclick={() => actions?.post('discord')}><Icon name="discord" />Discord<Icon name="arrow-up-right" /></button>
    <button data-go="telegram" onclick={() => actions?.post('telegram')}><Icon name="telegram" />Telegram<Icon name="arrow-up-right" /></button>
  </div>
</main>
<footer>
  <button id="select" title={current === 'servers' ? 'Вернуться на главную' : 'Выбрать сервер'} onclick={() => actions?.select()}>
    {#if frame?.server}<ServerBadge name={frame.server.name} icon={frame.server.icon} />{/if}
    <small>Сервер</small><b id="name" title={frame?.serverName}>{frame?.serverName ?? '—'}</b><Icon name="chevron-up" />
  </button>
  <LaunchBar />
</footer>
<Modal title="" titleId="title" closeId="dismiss">
  <div id="body"></div>
</Modal>
{#if searching && actions && frame}
  <QuickSearch {go} {frame} chooseServer={actions.chooseServer} dismiss={() => { searching = false }} />
{/if}
<Toast bind:this={toast} />
