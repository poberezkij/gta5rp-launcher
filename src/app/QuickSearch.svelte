<script lang="ts">
  import { onMount } from 'svelte'
  import { Icon, ServerBadge } from '../components/ui'
  import { pages, type Frame, type Page, type ShellActions } from './frame'

  let { go, frame, chooseServer, dismiss }: {
    go: (id: Page, keyboard: boolean) => void
    frame: Frame
    chooseServer: ShellActions['chooseServer']
    dismiss: () => void
  } = $props()
  let panel: HTMLDialogElement
  let field: HTMLInputElement
  let query = $state('')
  let index = $state(0)
  const sections = [...pages, ['settings', 'settings', 'Настройки']] as const
  const term = $derived(query.trim().toLowerCase())
  const results = $derived([
    ...sections.map(([id, glyph, name]) => ({ kind: 'page' as const, id, glyph, name })),
    ...frame.servers.map(row => ({ kind: 'server' as const, ...row })),
  ].filter(row => row.name.toLowerCase().includes(term)))
  const current = $derived(Math.min(index, results.length - 1))

  onMount(() => {
    panel.showModal()
    field.focus()
  })
  function choose(row: typeof results[number]) {
    panel.close()
    if (row.kind === 'page') go(row.id, true)
    else {
      chooseServer(row.id)
      document.getElementById('select')?.focus({ preventScroll: true })
    }
  }
  function move(event: KeyboardEvent) {
    const selected = results[current]
    if (event.isComposing || !selected) return
    if (event.key === 'Enter') {
      event.preventDefault()
      choose(selected)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      index = (current + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length
      panel.querySelectorAll('[role=option]')[index]?.scrollIntoView({ block: 'nearest' })
    }
  }
</script>

<dialog bind:this={panel} class="finder" aria-label="Быстрый переход" onclose={dismiss}>
  <div class="field">
    <Icon name="search" />
    <input bind:this={field} bind:value={query} role="combobox" aria-label="Раздел или сервер"
      aria-autocomplete="list" aria-expanded="true" aria-controls="destinations"
      aria-activedescendant={current >= 0 ? 'destination-' + current : undefined}
      placeholder="Найти раздел или сервер" autocomplete="off" spellcheck="false"
      onkeydown={move} oninput={() => { index = 0; panel.querySelector('#destinations')?.scrollTo(0, 0) }} />
    <button aria-label="Закрыть поиск" onclick={() => panel.close()}><Icon name="x" /></button>
  </div>
  <div id="destinations" role="listbox" aria-label="Результаты">
    {#each results as item, i (item.kind + item.id)}
      <button role="option" id={'destination-' + i} tabindex="-1" aria-selected={current === i}
        onclick={() => choose(item)}>
        {#if item.kind === 'server'}
          <ServerBadge name={item.name} icon={item.icon} />
        {:else}
          <Icon name={item.glyph} />
        {/if}
        <b>{item.name}</b>
        <small>{item.kind === 'page' ? 'Раздел' : item.id === frame.server?.id ? 'Выбранный сервер' : 'Сервер'}</small>
      </button>
    {/each}
  </div>
  {#if !results.length}<p role="status">Ничего не найдено. Проверьте название раздела или сервера.</p>{/if}
  <div class="help"><span>↑ ↓ &nbsp; Выбрать</span><span>Enter &nbsp; Перейти</span><span>Esc &nbsp; Закрыть</span></div>
</dialog>

<style>
  :global(body) dialog.finder[open] {
    width:min(540px,90vw); padding:0; background:var(--surface);
    display:flex; flex-direction:column; color:var(--text); overflow:hidden;
  }
  .field,.help { display:flex; gap:12px; align-items:center; padding:12px 18px; flex:none }
  .field { border-bottom:1px solid var(--line); color:var(--accentText) }
  .field input { flex:1; padding:8px; margin:0; font-size:16px; color:var(--text); background:transparent; min-width:0 }
  .field input::placeholder { color:var(--hint) }
  .field button { padding:8px; color:var(--hint) }
  #destinations { overflow:auto; max-height:50vh; padding:8px; scroll-padding:8px }
  #destinations button { width:100%; min-height:44px; text-align:left; color:var(--text); background:transparent }
  #destinations button:hover { background:var(--tile) }
  #destinations [aria-selected=true] { background:var(--tint); box-shadow:inset 3px 0 var(--accent) }
  #destinations :global(i),#destinations :global(.serverBadge) { width:22px; height:22px; justify-content:center }
  b { flex:1; font-weight:600; overflow-wrap:anywhere }
  small,p,.help { color:var(--hint); font-size:12px }
  p { padding:8px 20px 20px; margin:0; font-size:14px }
  .help { gap:22px; border-top:1px solid var(--line) }
  @media(forced-colors:active) { #destinations [aria-selected=true] { outline:2px solid Highlight; outline-offset:-2px } }
</style>
