<script lang="ts">
  import { flushSync, onMount } from 'svelte'
  import { Icon } from '../../components/ui'
  import { popover } from '../../app/frame'
  import { grouped, recent, type Notices, type Entry } from './model'

  let { messages, refresh }: { messages?: Notices; refresh: () => void } = $props()
  let bell: HTMLButtonElement, tray: HTMLElement, list: HTMLDivElement
  let visible = $state(false)
  let unreadOnly = $state(false)
  let summary = $state.raw(new Set<string>())
  const count = $derived(messages?.count ?? 0)
  const unreadLabel = $derived(count ? 'Непрочитанных уведомлений: ' + count : '')
  const rows = $derived(visible && messages ? grouped(messages, summary, unreadOnly) : [])

  function position() {
    if (!visible) return
    const box = bell.getBoundingClientRect()
    tray.style.right = Math.max(8, innerWidth - box.right) + 'px'
    tray.style.top = (bell.closest('header')?.getBoundingClientRect().bottom ?? box.bottom) + 'px'
  }

  function hide(restore = false) {
    if (!visible) return
    flushSync(() => { visible = false })
    if (restore) bell.focus({ preventScroll: true })
  }
  function tab(event: KeyboardEvent) {
    if (event.key !== 'Tab' || !visible) return
    const buttons = tray.querySelectorAll('button:enabled')
    const edge = event.shiftKey ? buttons[0] : buttons[buttons.length - 1]
    if (event.target !== edge) return
    event.preventDefault()
    hide(true)
    if (!event.shiftKey && bell.nextElementSibling instanceof HTMLButtonElement)
      bell.nextElementSibling.focus()
  }
  function toggle() {
    if (visible) return hide()
    refresh()
    flushSync(() => {
      unreadOnly = false
      summary = messages ? recent(messages) : new Set()
      visible = true
    })
    position()
    tray.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({ preventScroll: true })
    list.scrollTop = 0
  }
  function filter(only: boolean) {
    flushSync(() => { unreadOnly = only })
    list.scrollTop = 0
  }
  function read(item: Entry) {
    hide(true)
    messages?.mark([item])
    item.open()
  }
  function markAll() {
    if (messages) messages.mark(messages.entries)
    tray.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({ preventScroll: true })
  }
  function outside(e: Event) {
    if (visible && e.target instanceof Node && !tray.contains(e.target) && !bell.contains(e.target)) hide()
  }
  onMount(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !visible) return
      event.stopImmediatePropagation()
      event.preventDefault()
      hide(true)
    }
    document.addEventListener('keydown', escape, true)
    return () => document.removeEventListener('keydown', escape, true)
  })
</script>

<svelte:document onpointerdown={outside} onfocusin={outside} />
<svelte:window onresize={position} onblur={() => hide()} onkeydown={tab} />
<button id="notices" bind:this={bell} aria-label="Уведомления"
  aria-describedby={count ? 'unreadLabel' : undefined} title={unreadLabel || 'Уведомления'} aria-controls="noticeTray" aria-expanded={visible} onclick={toggle}>
  <span id="unreadLabel" hidden>{unreadLabel}</span>
  <Icon name="bell" /><b id="badge" aria-hidden="true">{messages?.badge || ''}</b>
</button>
<section id="noticeTray" class="notices" aria-label="Уведомления" bind:this={tray} hidden={!visible} {@attach popover}>
  <div class="line"><h2>Уведомления</h2>
    <button data-notice="mark" onclick={markAll} disabled={!count}>Отметить все прочитанными</button>
  </div>
  <div class="noticeFilter">
    <button data-notice="all" aria-pressed={!unreadOnly} onclick={() => filter(false)}>Все</button>
    <button data-notice="unread" aria-pressed={unreadOnly} onclick={() => filter(true)}>Непрочитанные · {count}</button>
  </div>
  <div class="noticeList" bind:this={list}>
    {#if !rows.length}
      <p class="noticeEmpty">{unreadOnly ? 'Вы всё прочитали' : 'Уведомлений пока нет'}</p>
    {:else if !count}
      <p class="noticeDone"><Icon name="check" />Вы всё прочитали</p>
    {/if}
    {#each rows as {item, heading, unread, type, ago} (item.id)}
      {#if heading}<h3 class="noticeDay">{heading}</h3>{/if}
      <button class={['notice', { unread, noticeError:item.kind === 'circle-alert' }]}
        data-notice={item.id} onclick={() => read(item)}>
        <Icon name={item.kind} />
        <div><small class="noticeType">{type}</small><b title={item.title}>{item.title}</b>
          {#if item.desc}<small>{item.desc}</small>{/if}
        </div>
        <small>{ago}</small>
      </button>
    {/each}
  </div>
</section>
