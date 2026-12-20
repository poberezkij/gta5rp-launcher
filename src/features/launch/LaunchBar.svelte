<script lang="ts">
  import { Icon, Tabs } from '../../components/ui'
  import { launch, actions } from './index'

  const glyphs: Partial<Record<typeof $launch.phase, string>> = {
    scanning: 'refresh-cw', ready: 'play', setup: 'folder', edition: 'gamepad-2',
    refresh: 'refresh-cw', pending: 'refresh-cw',
  }
  const editions = ['Legacy', 'Enhanced'].map(id => ({ id, label: id }))
  const glyph = $derived(glyphs[$launch.phase])
  const color = $derived($launch.latency == null ? undefined
    : $launch.latency < 70 ? 'var(--good)' : $launch.latency < 140 ? 'var(--warn)' : 'var(--bad)')
  let stopping = $state(false)

  async function stop() {
    if (stopping) return
    stopping = true
    try { await $actions?.stopWait() } finally { stopping = false }
  }
</script>

<span id="modeDescription" hidden>Открыть настройки игры</span>
<button id="mode" aria-describedby="modeDescription" title={$launch.label + ' · ' + $launch.hint + ' · Открыть настройки игры'}
  onclick={() => $actions?.settings()}>
  <b aria-live="polite">{$launch.label}</b>
  <small>{$launch.hint}{#if $launch.ping}<span style:color title="ICMP · время ответа узла сервера">{$launch.ping}</span>{/if}</small>
</button>
<div id="editions" hidden={!$launch.choosing || (!$launch.edition && !$launch.setup)}>
  {#if $launch.choosing && $launch.setup}
    <button class="setupScan" title="Повторить поиск GTA V и проверить RAGE MP и магазин"
      onclick={() => $actions?.checkPaths()}>Найти игру</button>
  {:else if $launch.choosing && $launch.edition}
    {#if $launch.multiple}
      <Tabs options={editions} value={$launch.edition} change={value => $actions?.selectEdition(value)}
        label="Версия GTA V для следующего запуска" />
    {:else}
      <b>{$launch.edition}</b>
    {/if}
  {/if}
</div>
<div id="waitActions" hidden={!$launch.waiting}>
  <button id="focusRage" hidden={!$launch.rageRunning} title="Перейти в открытое окно RAGE MP"
    onclick={() => $actions?.focusRage()}>RAGE MP ↗</button>
  <button id="stopWait" disabled={stopping} aria-busy={stopping} title="Остановить ожидание. RAGE MP и игра останутся открытыми."
    onclick={stop}>{stopping ? 'Отмена…' : 'Не ждать'}</button>
</div>
<button id="play" class={{ running: $launch.phase === 'running' }} disabled={$launch.disabled || !$actions}
  aria-describedby="mode" data-step={$launch.step} data-phase={$launch.phase} onclick={() => $actions?.play()}
  >{#if glyph}<Icon name={glyph} />{/if}{$launch.action}</button>
