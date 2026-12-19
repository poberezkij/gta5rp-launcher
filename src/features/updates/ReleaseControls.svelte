<script lang="ts">
  import { Icon } from '../../components/ui'
  import { releaseBar } from './release'

  const bar = $derived($releaseBar)
  const busy = $derived(bar?.progress != null)
  const label = $derived(bar?.afterGame ? 'После игры · ' + bar.afterGame :
    busy ? bar?.progressText : bar?.available ? 'Обновить до ' + bar.available : '')
  const title = $derived(bar?.afterGame ? 'Изменить время установки' :
    bar?.detail ? [bar.source, bar.detail].filter(Boolean).join(' · ') : undefined)
</script>

<button id="updateNow" class={{ downloading: busy, available: !!bar?.available }}
  aria-live="polite" aria-label={bar?.detail ? label + ' · ' + bar.detail : undefined}
  style:--progress={(bar?.progress || 0) + '%'} {title}
  hidden={!bar?.available && !busy} disabled={busy} onclick={bar?.open}>
  {#if bar?.available || busy}
    <Icon name="download" />{label}
    {#if bar?.detail}<span class="transferDetail">{bar.detail}</span>{/if}
  {/if}
</button>
<button id="cancelDownload" aria-label="Отменить загрузку" title="Отменить загрузку"
  hidden={!bar?.canCancel} disabled={bar?.cancelling} onclick={bar?.cancel}><Icon name="x" /></button>
