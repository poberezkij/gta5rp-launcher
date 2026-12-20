<script lang="ts">
  import { Icon } from '../../components/ui'
  import { releaseBar } from './release'

  const bar = $derived($releaseBar)
  const busy = $derived(bar?.progress != null)
  let waiting = $state(false)
  const label = $derived(bar?.afterGame ? 'После игры · ' + bar.afterGame :
    waiting ? 'Ждём ответ · ' + bar.progress + '%' :
    busy ? bar?.progressText : bar?.available ? 'Обновить до ' + bar.available : '')
  const detail = $derived(waiting ? bar.source : bar?.detail)
  const title = $derived(bar?.afterGame ? 'Изменить время установки' :
    waiting ? 'Новые данные о загрузке пока не поступили' :
    detail && bar.source && detail !== bar.source ? bar.source + ' · ' + detail : detail || undefined)

  // Keep the last confirmed percentage, but never present an old ETA as live.
  $effect(() => {
    if (!bar?.canCancel || bar.cancelling || bar.sampledAt === undefined) return
    const remaining = 15_000 - (performance.now() - bar.sampledAt)
    if (remaining <= 0) {
      waiting = true
      return () => { waiting = false }
    }
    const timer = setTimeout(() => { waiting = true }, remaining)
    return () => {
      clearTimeout(timer)
      waiting = false
    }
  })
</script>

<button id="updateNow" class={{ downloading: busy, available: !!bar?.available }}
  aria-live="polite" aria-label={detail ? label + ' · ' + detail : undefined}
  style:--progress={(bar?.progress || 0) + '%'} {title}
  hidden={!bar?.available && !busy} disabled={busy} onclick={bar?.open}>
  {#if bar?.available || busy}
    <Icon name="download" />{label}
    {#if detail}<span class="transferDetail">{detail}</span>{/if}
  {/if}
</button>
<button id="cancelDownload" aria-label="Отменить загрузку" title="Отменить загрузку"
  hidden={!bar?.canCancel} disabled={bar?.cancelling} onclick={bar?.cancel}><Icon name="x" /></button>
