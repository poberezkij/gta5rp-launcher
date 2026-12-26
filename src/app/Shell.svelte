<script lang="ts">
  import { flushSync, onMount } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import { serverRefresh } from './manualRefresh'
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
  import Community from './Community.svelte'
  import { pages, links, buttons, type Frame, type ShellActions } from './frame'
  import { observeDialogs } from './dialog'
  import Logo from '../branding/Logo.svelte'
  import Skyline from '../branding/Skyline.svelte'
  import { launcherTitle, projectStatus } from '../domain/identity.ts'

  let boot = $state.raw({ step: 0, label: 'Подготовка лаунчера' })
  export function bootProgress(step: number, label: string) { boot = { step, label } }
  let toast: Toast
  let actions = $state.raw<ShellActions>()
  let frame = $state.raw<Frame>()
  let messages = $state.raw<Notices>()
  const refreshing = $derived($serverRefresh)
  const current = $derived(frame?.page ?? 'home')
  const narrow = new MediaQuery('(max-width: 819px)')
  let expanded = $state(false)
  let toggle: HTMLButtonElement
  let rail: HTMLElement
  export function notify(message: string) { toast.show(message) }
  export function bind(value: ShellActions) { actions = value }
  export function update(value: Frame) { frame = value }
  export function notices(value: Notices) { messages = value }

  onMount(observeDialogs)
  onMount(observeWeather)
  function closeMenu() {
    if (!expanded) return
    expanded = false
    toggle.focus({ preventScroll: true })
  }
  function toggleMenu() {
    if (expanded) return closeMenu()
    flushSync(() => { expanded = true })
    document.getElementById(current)?.focus()
  }
  $effect(() => {
    if (!expanded) return
    if (!narrow.current) {
      expanded = false
      return
    }
    function dismiss(event: Event) {
      const el = event.target
      if (el instanceof Element && !rail.contains(el) && !toggle.contains(el) && !el.closest('#communityMenu'))
        expanded = false
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  })
  function go(id: Frame['page'], keyboard: boolean) {
    closeMenu()
    if (keyboard && id === 'servers' && current !== id) return actions?.select()
    actions?.navigate(id)
    if (keyboard) document.getElementById('content')?.focus({ preventScroll: true })
  }
  function keydown(event: KeyboardEvent) {
    if (event.defaultPrevented) return
    if (event.key === 'F11' && actions && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
      event.preventDefault()
      if (!event.repeat) actions.post('max')
      return
    }
    if (event.key === 'Escape' && expanded) {
      event.preventDefault()
      return closeMenu()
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
<aside id="navigationRail" class={{ expanded }} bind:this={rail}>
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
      <button data-go={key} onclick={() => { closeMenu(); actions?.post(key) }}><Icon name={glyph} />{text}<Icon name="external-link" /></button>
    {/each}
  </div>
  <div class="railCity"><Skyline /></div>
  <Community {actions} />
  <button id="settings" class={{active: current === 'settings'}} aria-current={current === 'settings' ? 'page' : undefined}
    onclick={event => go('settings', event.detail === 0)}><Icon name="settings" />Настройки</button>
  <Snow compact />
</aside>
<header>
  <button class="navToggle" aria-label="Меню разделов" aria-controls="navigationRail" aria-expanded={expanded}
    bind:this={toggle} onclick={toggleMenu}>
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
      <path d={expanded ? 'M6 6L18 18M6 18L18 6' : 'M3 5H21M3 12H21M3 19H21'} />
    </svg>
  </button>
  <div class="compactBrand" title={launcherTitle}><Logo /><small>{projectStatus}</small></div>
  <span id="status" title={frame?.title} class={{on:frame?.hasData}}
    {@attach node => paintCount(node, refreshing ? undefined : frame?.total, ' онлайн', refreshing ? 'Обновляем…' : frame?.status ?? 'Получаем данные…')}></span>
  <ReleaseControls />
  <NoticesPanel {messages} refresh={() => actions?.noticeCount()} />
  {#each buttons as [key, glyph, label]}
    <button data-go={key} aria-label={label} title={label} aria-keyshortcuts={key === 'max' ? 'F11' : undefined}
      onclick={() => actions?.post(key)}><Icon name={glyph} /></button>
  {/each}
</header>
<main class={{wide: current !== 'home'}}>
  <section id="content" tabindex="-1" aria-labelledby={current}></section>
  <section class="summary">
    <div class="line"><h2><button class="openServers" aria-label="Все серверы" onclick={event => go('servers', event.detail === 0)}>Серверы<Icon name="chevron-right" /></button></h2>
      <small id="serverTime" title={frame?.lastSuccess} class={{lost:frame?.offline}}>{frame?.checkedAt ?? ''}</small>
      <button id="refresh" aria-label="Обновить список" title="Обновить список серверов" aria-busy={refreshing} aria-disabled={refreshing} onclick={serverRefresh.start}>
        <Icon name="refresh-cw" />
      </button>
    </div>
    <HomeSidebar status={refreshing ? 'Обновляем список…' : frame?.offline ? 'Список недоступен' : 'Получаем список…'} />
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
<Toast bind:this={toast} />
