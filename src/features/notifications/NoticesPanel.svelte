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
  const rows = $derived(visible && messages ? grouped(messages, summary, unreadOnly) : [])

  function position() {
    if (!visible) return
    const box = bell.getBoundingClientRect()
    tray.style.right = Math.max(8, innerWidth - box.right) + 'px'
    tray.style.top = (bell.closest('header')?.getBoundingClientRect().bottom ?? box.bottom) + 'px'
  }

  function hide() { flushSync(() => { visible = false }) }
  function toggle() {
    if (visible) return hide()
    refresh()
    flushSync(() => {
      unreadOnly = false
      summary = messages ? recent(messages) : new Set()
      visible = true
    })
    position()
    list.scrollTop = 0
  }
  function filter(only: boolean) {
    flushSync(() => { unreadOnly = only })
    list.scrollTop = 0
  }
  function read(item: Entry) {
    hide()
    messages?.mark([item])
    item.open()
  }
  function markAll() {
    if (messages) messages.mark(messages.entries)
    tray.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({ preventScroll: true })
  }
  function outside(e: PointerEvent) {
    if (visible && e.target instanceof Node && !tray.contains(e.target) && !bell.contains(e.target)) hide()
  }
  onMount(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !visible) return
      event.stopImmediatePropagation()
      hide()
      bell.focus()
    }
    document.addEventListener('keydown', escape, true)
    return () => document.removeEventListener('keydown', escape, true)
  })
</script>

<svelte:document onpointerdown={outside} />
<svelte:window onresize={position} />
<button id="notices" bind:this={bell} aria-label="Уведомления" aria-controls="noticeTray" aria-expanded={visible} onclick={toggle}>
  <Icon name="bell" /><b id="badge">{messages?.badge || ''}</b>
</button>
<section id="noticeTray" class="notices" aria-label="Уведомления" bind:this={tray} hidden={!visible} {@attach popover}>
  <div class="line"><h2>Уведомления</h2>
    <button data-notice="mark" onclick={markAll} disabled={!count}>Прочитать все</button>
  </div>
  <div class="noticeFilter">
    <button data-notice="all" aria-pressed={!unreadOnly} onclick={() => filter(false)}>Все</button>
    <button data-notice="unread" aria-pressed={unreadOnly} onclick={() => filter(true)}>Непрочитанные · {count}</button>
  </div>
  <div class="noticeList" bind:this={list}>
    {#if !count}<p class="noticeEmpty">Вы всё прочитали</p>{/if}
    {#each rows as {item, heading, unread, type, ago}}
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
