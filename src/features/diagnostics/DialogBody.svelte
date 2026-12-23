<script lang="ts">
  import { flushSync } from 'svelte'
  import { Button, Icon } from '../../components/ui'
  import GameChecks from './GameChecks.svelte'
  import Services from './Services.svelte'
  import type { DialogModel } from './model'

  let { view }: { view: DialogModel } = $props()
  let field = $state<HTMLTextAreaElement>()
  let note = $state('')
  let copyLabel = $state('Скопировать отчёт')

  function apply() {
    if (view.kind !== 'transfer' || !field) return
    const error = view.apply(field.value)
    if (error) {
      flushSync(() => { note = error })
      field.focus()
    }
  }

  async function copy() {
    if (!field) return
    field.select()
    try {
      await navigator.clipboard.writeText(field.value)
      copyLabel = 'Скопировано'
    } catch {
      copyLabel = 'Нажмите Ctrl+C'
      if (document.execCommand?.('copy')) copyLabel = 'Скопировано'
    }
  }
</script>

{#if view.kind === 'diagnostic'}
  {#await import('./Center.svelte')}
    <p role="status">Открываем диагностику…</p>
  {:then module}
    <module.default temporary={view.temporary} />
  {:catch}
    <p role="alert">Не удалось открыть диагностику. Закройте окно и повторите попытку.</p>
  {/await}
{:else if view.kind === 'notice'}
  <p id={view.id}>{view.text}</p>
  {#if view.note}<small>{view.note}</small>{/if}
  {#each view.actions as action (action.label)}
    <Button variant={action.primary ? 'primary' : 'secondary'} class={{ installRelease: action.primary }} onclick={action.click}>{action.label}</Button>
  {/each}
{:else if view.kind === 'transfer'}
  <Button onclick={view.copy}>Скопировать настройки</Button>
  <label for="settingsCode">Код настроек</label>
  <textarea id="settingsCode" aria-describedby="settingsNote" maxlength="8192" aria-invalid={!!note} oninput={() => { note = '' }}
    placeholder="Вставьте код настроек" bind:this={field}></textarea>
  <small id="settingsNote" role="status">{note || 'Импорт заменит текущие настройки.'}</small>
  <Button onclick={apply}>Импортировать</Button>
{:else if view.kind === 'game'}
  <GameChecks {view} />
{:else if view.kind === 'paths'}
  <div class="serviceList pathChecks" id="pathChecks" aria-live="polite">
    <p>{view.text}</p>
    {#each view.checks ?? [] as check (check.name)}
      <div class="serviceRow" data-ok={check.ok}>
        <Icon name={check.ok === undefined ? 'info' : check.ok ? 'check' : 'circle-alert'} />
        <div><b>{check.name}</b><small>{check.detail}</small></div>
        {#if check.pick}
          <Button aria-label={'Указать путь к ' + check.name} onclick={check.pick}>Указать</Button>
        {/if}
      </div>
    {/each}
    {#if view.button}
      <Button onclick={view.button.click}>{view.button.label}</Button>
    {/if}
  </div>
{:else if view.kind === 'journal'}
  <textarea class="logText" readonly aria-label="Диагностика" bind:this={field} value={view.text}></textarea>
  <Button onclick={copy}>{copyLabel}</Button>
  <Button onclick={view.clear}>Очистить журнал</Button>
{:else if view.kind === 'history'}
  {#each [{ label: 'Обновления', rows: view.attempts }, { label: 'Первый запуск на этом ПК', rows: view.versions }] as group (group.label)}
    {#if group.rows.length}
      <b>{group.label}</b>
      <div class="serviceList">
        {#each group.rows as item, i (i)}
          <div class="serviceRow"><b>{item.title}</b><small>{item.status}</small></div>
        {/each}
      </div>
    {/if}
  {/each}
  {#if !view.attempts.length && !view.versions.length}
    <small>Нет сохранённых записей.</small>
  {/if}
{:else}
  <Services check={view.check} />
{/if}
