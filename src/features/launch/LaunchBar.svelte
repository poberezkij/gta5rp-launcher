<script lang="ts">
  import { Icon, Tabs } from '../../components/ui'
  import { launch, actions } from './index'

  const glyphs: Partial<Record<typeof $launch.phase, string>> = {
    scanning: 'refresh-cw', ready: 'play', failed: 'play', setup: 'folder', edition: 'gamepad-2',
    refresh: 'refresh-cw', pending: 'refresh-cw',
  }
  const editions = ['Legacy', 'Enhanced'].map(id => ({ id, label: id }))
  const glyph = $derived(glyphs[$launch.phase])
  const failed = $derived($launch.phase === 'failed')
  const description = $derived(failed ? 'Открыть подробности ошибки' : 'Открыть настройки игры')
  const color = $derived($launch.latency == null ? undefined
    : $launch.latency < 70 ? 'var(--good)' : $launch.latency < 140 ? 'var(--warn)' : 'var(--bad)')
  let stopping = $state(false)
  let play: HTMLButtonElement

  // A native disabled button loses focus during the check. Restore it before
  // the error dialog opens, unless the user has moved to another control.
  $effect(() => {
    if (failed && document.activeElement === document.body) play.focus({ preventScroll: true })
  })

  async function stop() {
    if (stopping) return
    stopping = true
    try { await $actions?.stopWait() } finally { stopping = false }
  }
</script>

<span id="modeDescription" hidden>{description}</span>
<button id="mode" aria-describedby="modeDescription" title={$launch.label + ' · ' + $launch.hint + ' · ' + description}
  onclick={() => $actions?.mode()}>
  <b aria-live="polite">{$launch.label}</b>
  <small>{$launch.hint}{#if $launch.ping}<span style:color title="ICMP · время ответа узла сервера">{$launch.ping}</span>{/if}</small>
</button>
<div id="editions" hidden={!$launch.edition && $launch.phase !== 'setup'}>
  {#if $launch.phase === 'setup'}
    <button class="setupScan" title="Повторить поиск GTA V и проверить RAGE MP и магазин"
      onclick={() => $actions?.checkPaths()}>Найти игру</button>
  {:else if $launch.edition}
    <Tabs options={editions} value={$launch.edition} change={value => $actions?.selectEdition(value)}
      label="Версия GTA V для следующего запуска" />
  {/if}
</div>
<div id="waitActions" hidden={!$launch.waiting}>
  <button id="stopWait" disabled={stopping} aria-busy={stopping} title="Остановить ожидание. RAGE MP и игра останутся открытыми."
    onclick={stop}>{stopping ? 'Отмена…' : 'Не ждать'}</button>
</div>
<button id="play" bind:this={play} class={{ running: $launch.phase === 'running' }} disabled={$launch.disabled || !$actions}
  aria-describedby="mode" data-phase={$launch.phase} onclick={() => $actions?.play()}
  >{#if glyph}<Icon name={glyph} />{/if}{$launch.action}</button>
