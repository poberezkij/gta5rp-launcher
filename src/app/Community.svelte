<script lang="ts">
  import { flushSync, onMount } from 'svelte'
  import { Icon } from '../components/ui'
  import { community, popover, type ShellActions } from './frame'

  let { actions }: { actions?: ShellActions } = $props()
  let trigger: HTMLButtonElement
  let menu: HTMLDivElement
  let visible = $state(false)

  function position() {
    if (!visible) return
    const box = trigger.getBoundingClientRect()
    Object.assign(menu.style, {
      left: box.left + 'px', bottom: innerHeight - box.top + 7 + 'px',
      maxHeight: Math.max(0, box.top - 16) + 'px', width: box.width + 'px',
    })
  }
  function close(restore = false) {
    if (!visible) return
    flushSync(() => { visible = false })
    if (restore) trigger.focus({ preventScroll: true })
  }
  function open(last = false) {
    if (!actions) return
    flushSync(() => { visible = true })
    position()
    const items = menu.querySelectorAll('button')
    items[last ? items.length - 1 : 0]?.focus()
  }
  function move(event: KeyboardEvent) {
    if (event.key === 'Tab') return close(true)
    const items = [...menu.querySelectorAll('button')]
    const i = items.findIndex(item => item === document.activeElement)
    const index = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[event.key]
    if (index === undefined) return
    event.preventDefault()
    items[(index + items.length) % items.length]?.focus()
  }
  function outside(event: Event) {
    const target = event.target
    if (visible && target instanceof Node && !menu.contains(target) && !trigger.contains(target)) close()
  }
  onMount(() => {
    const controller = new AbortController()
    const signal = controller.signal
    document.addEventListener('keydown', e => {
      if (!visible || e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      close(true)
    }, { capture: true, signal })
    trigger.closest('aside')?.addEventListener('scroll', position, { signal })
    return () => controller.abort()
  })
</script>

<svelte:window onblur={() => close()} onresize={position} />
<svelte:document onpointerdown={outside} onfocusin={outside} />
<button bind:this={trigger} id="community" aria-controls="communityMenu" aria-haspopup="menu" aria-expanded={visible}
  onclick={() => visible ? close(true) : open()}
  onkeydown={event => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      open(event.key === 'ArrowUp')
    }
  }}>
  <Icon name="users" />Сообщество<Icon name="chevron-up" />
</button>
<section {@attach popover} aria-label="Ссылки сообщества" hidden={!visible} style="position:absolute">
  <div bind:this={menu} role="menu" id="communityMenu" aria-labelledby="community" tabindex="-1" hidden={!visible} onkeydown={move}>
    {#each community as [key, label]}
      <button role="menuitem" tabindex="-1" class="communityLink" onclick={() => { close(true); actions?.post(key) }}>
        <Icon name={key === 'wiki' ? 'globe' : key} /><span>{label}</span><Icon name="arrow-up-right" />
      </button>
    {/each}
  </div>
</section>
