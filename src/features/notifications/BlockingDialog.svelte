<script lang="ts">
  import { Icon } from '../../components/ui'
  import { launcherName } from '../../domain/identity.ts'

  let { mode }: { mode: 'startup' | 'close' | 'maintenance' } = $props()
  const startup = $derived(mode === 'startup')
  let panel: HTMLDialogElement
  export function element() { return panel }
</script>

<dialog class={['legalPanel', { legalFirst: startup }]} aria-labelledby="blockingTitle" aria-describedby="blockingMessage"
  bind:this={panel} oncancel={event => { if (startup) event.preventDefault() }}>
  <div class="legalHeading">
    <Icon name="triangle-alert" />
    <div><small>{launcherName}</small>
      <h2 id="blockingTitle">{startup ? 'Не удалось открыть лаунчер' : 'Настройки не сохранены'}</h2>
    </div>
  </div>
  <p id="blockingMessage" class="legalLead">{startup
    ? 'Не удалось завершить подготовку окна. Повторите запуск или закройте лаунчер.'
    : 'Последние изменения могут пропасть после перезапуска. Проверьте свободное место и доступ к папке настроек.'}</p>
  <div class="legalActions">
    {#if !startup}
      <button class="legalPlain" onclick={() => panel.close('cancel')}>Отмена</button>
    {/if}
    <button class="legalPlain" onclick={() => panel.close('continue')}>
      {startup ? 'Выйти' : mode === 'close' ? 'Выйти без сохранения' : 'Продолжить без сохранения'}
    </button>
    <button class="legalPrimary" onclick={() => panel.close('retry')}>Повторить</button>
  </div>
</dialog>
