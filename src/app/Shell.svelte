<script lang="ts">
  import { onMount } from 'svelte'
  import { Icon, Modal, Progress, ServerBadge, Toast } from '../components/ui'
  import LaunchBar from '../features/launch/LaunchBar.svelte'
  import LaunchPanel from '../features/launch/LaunchPanel.svelte'
  import ReleaseControls from '../features/updates/ReleaseControls.svelte'
  import NoticesPanel from '../features/notifications/NoticesPanel.svelte'
  import type { Notices } from '../features/notifications/model'
  import HomeSidebar from '../features/home/HomeSidebar.svelte'
  import Latest from '../features/home/Latest.svelte'
  import { paintCount } from '../features/home/counter'
  import Snow from './Snow.svelte'
  import { observeWeather } from './snow'
  import Community from './Community.svelte'
  import { pages, links, buttons, type Frame, type ShellActions } from './frame'
  import { observeDialogs } from './dialog'
  import logo from '../../ui/logo.svg'

  let boot = $state.raw({ step: 0, label: 'Подготовка лаунчера' })
  export function bootProgress(step: number, label: string) { boot = { step, label } }
  let toast: Toast
  let actions = $state.raw<ShellActions>()
  let frame = $state.raw<Frame>()
  let messages = $state.raw<Notices>()
  let refreshing = $state(false)
  const current = $derived(frame?.page ?? 'home')
  export function notify(message: string) { toast.show(message) }
  export function bind(value: ShellActions) { actions = value }
  export function update(value: Frame) { refreshing = false; frame = value }
  export function notices(value: Notices) { messages = value }

  onMount(observeDialogs)
  onMount(observeWeather)
  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented) return
    if (event.key === 'Escape' && !document.querySelector('dialog[open]')) actions?.escape()
    if (event.altKey && event.key === 'F4') actions?.altF4(event)
  }
</script>

<svelte:window onkeydown={keydown} />
<div id="intro">
  <div class="curtain"></div><div id="introLogo"></div>
  <div class="boot">
    <Progress id="bootProgress" label="Загрузка" max={4} value={boot.step} />
    <span id="bootLabel">{boot.label}</span>
  </div>
</div>
<aside>
  <strong><img id="brand" src={logo} alt="GTA5RP" hidden /><span id="fallback">GTA5<span>RP</span></span></strong>
  <nav aria-label="Разделы лаунчера">
    {#each pages as [id, glyph, name]}
      <button {id} class={{ active: id === current }} aria-current={id === current ? 'page' : undefined}
        onclick={() => actions?.navigate(id)}><Icon name={glyph} />{name}</button>
    {/each}
  </nav>
  <div class="links">
    {#each links as [key, glyph, text]}
      <button data-go={key} onclick={() => actions?.post(key)}><Icon name={glyph} />{text}<Icon name="external-link" /></button>
    {/each}
  </div>
  <Community {actions} />
  <button id="settings" class={{active: current === 'settings'}} aria-current={current === 'settings' ? 'page' : undefined}
    onclick={() => actions?.navigate('settings')}><Icon name="settings" />Настройки</button>
  <Snow />
</aside>
<header>
  <span class="caption">GTA5RP Launcher <small>Неофициальный</small></span>
  <span id="status" title={frame?.title} class={{on:frame?.hasData}}
    {@attach node => paintCount(node, refreshing ? undefined : frame?.total, ' онлайн', refreshing ? 'Обновляем…' : frame?.status ?? 'Получаем данные…')}></span>
  <ReleaseControls />
  <NoticesPanel {messages} refresh={() => actions?.noticeCount()} />
  {#each buttons as [key, glyph, label]}
    <button data-go={key} aria-label={label} onclick={() => actions?.post(key)}><Icon name={glyph} /></button>
  {/each}
</header>
<main class={{wide: current !== 'home'}}>
  <section id="content"></section>
  <section class="summary">
    <div class="line"><h2>Серверы</h2>
      <small id="serverTime" title={frame?.lastSuccess} class={{lost:frame?.offline}}>{frame?.checkedAt ?? ''}</small>
      <button id="refresh" aria-label="Обновить список" onclick={() => { refreshing = true; actions?.refresh() }}>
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
  <LaunchPanel />
  <button id="select" onclick={() => actions?.select()}>
    {#if frame?.server}<ServerBadge name={frame.server.name} icon={frame.server.icon} />{/if}
    <small>Сервер</small><b id="name">{frame?.serverName ?? '—'}</b><Icon name="chevron-up" />
  </button>
  <LaunchBar />
</footer>
<Modal title="" titleId="title" closeId="dismiss">
  <div id="body"></div>
</Modal>
<Toast bind:this={toast} />
