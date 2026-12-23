<script lang="ts">
  import { Icon } from '../../components/ui'
  import type { Server, Actions } from './model'

  let { server, move }: { server: Server; move: Actions['move'] } = $props()
  let handle: HTMLButtonElement
  let target: HTMLElement | null = null

  function clear() {
    handle.parentElement?.classList.remove('dragging')
    target?.classList.remove('dropAbove', 'dropBelow')
    target = null
  }
  function keyboard(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    const row = handle.parentElement
    const adjacent = event.key === 'ArrowUp' ? row?.previousElementSibling : row?.nextElementSibling
    const id = adjacent?.getAttribute('data-favorite')
    if (id) move(server.id, id)
  }
  function drag(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary) return
    handle.setPointerCapture(event.pointerId)
    handle.parentElement?.classList.add('dragging')
  }
  function over(event: PointerEvent) {
    const row = handle.parentElement
    if (!row || !handle.hasPointerCapture(event.pointerId)) return
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('.row[data-favorite]')
    target?.classList.remove('dropAbove', 'dropBelow')
    target = hit && hit !== row && row.parentElement?.contains(hit) ? hit : null
    if (target) target.classList.add(target.offsetTop < row.offsetTop ? 'dropAbove' : 'dropBelow')
  }
  function drop(event: PointerEvent) {
    if (!handle.hasPointerCapture(event.pointerId)) return
    const id = target?.dataset.favorite
    clear()
    if (id) move(server.id, id)
  }
</script>

<button class="dragFavorite" title="Перетащите или используйте стрелки" aria-keyshortcuts="ArrowUp ArrowDown" aria-label={'Переместить ' + server.name + ' · перетащите или используйте стрелки'}
  bind:this={handle} onkeydown={keyboard} onpointerdown={drag} onpointermove={over}
  onpointerup={drop} onpointercancel={clear} onlostpointercapture={clear}><Icon name="grip" /></button>
