<script lang="ts">
  import { onMount } from 'svelte'
  import { Button, Icon } from '../../components/ui'
  import { invoke } from '../../core/runtime'
  import { parseDiagnostic, type Diagnostic } from '../../bridge/ipc'

  let { isolated = false, temporary = false }: { isolated?: boolean; temporary?: boolean } = $props()
  const clients = { legacy: 'GTA V Legacy', enhanced: 'GTA V Enhanced', rage: 'RAGE MP', updater: 'Обновление RAGE MP', steam: 'Steam', epic: 'Epic Games', rockstar: 'Rockstar' }
  const checks = { ready: 'Готово', missing: 'Не найдено', incomplete: 'Проверьте файлы', unknown: 'Нет данных' }
  const config = { valid: 'В порядке', missing: 'Нет файла', future: 'Новая версия', unreadable: 'Нет доступа', invalid: 'Повреждён' }
  const stages: Record<string, string> = { updateChecked: 'Проверено', updateError: 'Ошибка проверки', installError: 'Ошибка установки',
    verifying: 'Проверка пакета', installing: 'Установка', restarting: 'Перезапуск',
    verified: 'Пакет проверен', deferred: 'Отложено', downloading: 'Загрузка', downloadCancelled: 'Отменено' }
  let snapshot = $state.raw<{ id: string; text: string; data: Diagnostic }>()
  let pending = $state<'check' | 'restore' | 'save' | ''>('check')
  let feedback = $state('')
  let confirm = $state<string>()
  let restored = $state(false)
  let disposed = false

  function release(id: string) {
    void invoke('diagnostic_close', { id }).catch(() => {})
  }
  async function refresh() {
    pending = 'check'
    confirm = undefined
    feedback = ''
    if (snapshot) release(snapshot.id)
    snapshot = undefined
    try {
      const result = await invoke('diagnostic_report')
      if (disposed) return release(result.id)
      try { snapshot = { ...result, data: parseDiagnostic(result.text) } }
      catch { release(result.id); feedback = 'Не удалось прочитать отчёт. Повторите проверку.' }
    } catch { feedback = 'Проверка недоступна. Попробуйте ещё раз.' }
    finally { pending = '' }
  }
  onMount(() => {
    void refresh()
    return () => {
      disposed = true
      if (snapshot) release(snapshot.id)
    }
  })
  async function save() {
    if (!snapshot || pending) return
    pending = 'save'
    feedback = ''
    try {
      feedback = await invoke('diagnostic_save', { id: snapshot.id }) ? 'Отчёт сохранён на компьютере.' : 'Сохранение отменено.'
    } catch { feedback = 'Не удалось сохранить отчёт. Обновите сводку и выберите новое имя файла .json.' }
    finally { pending = '' }
  }
  async function recover() {
    if (!snapshot || pending) return
    pending = 'restore'
    feedback = ''
    try {
      if (confirm) {
        await invoke('settings_restore', { token: confirm })
        restored = true
        await refresh()
        feedback = 'Копия восстановлена. Закройте и снова откройте лаунчер.'
      } else {
        const check = await invoke('settings_recovery')
        if (!check.token || check.primary !== snapshot.data.settings.primary || check.backup !== 'valid') throw Error()
        confirm = check.token
      }
    } catch { confirm = undefined; feedback = 'Не удалось восстановить настройки. Обновите сводку и проверьте доступ к файлам.' }
    finally { pending = '' }
  }
</script>

<div class={["center", { isolated }]}>
  {#if isolated}
    <div class="safeHeading">
      <h1>Безопасный запуск</h1>
      <Button disabled={pending === 'restore'} onclick={() => invoke('dispatch', { message: 'close' }).catch(() => feedback = 'Не удалось закрыть окно.')}>Закрыть лаунчер</Button>
    </div>
    <p>Сеть, обновления и запуск игры отключены. Чтобы вернуться в обычный режим, закройте окно и откройте лаунчер без параметров.</p>
  {/if}
  {#if temporary && !restored}
    <p role="alert">Основные настройки не загрузились. Изменения в этом сеансе не сохранятся.</p>
  {/if}
  {#if snapshot}
    {const data = $derived(snapshot.data)}
    {const health = $derived(data.settings)}
    <div class="facts">
      <div><small>Лаунчер</small><b>{data.version}</b></div>
      <div><small>Серверы</small><b>{data.safeMode ? 'Отключены' : data.network.portal === null ? 'Нет данных' : data.network.portal ? data.network.servers ?? 'Нет данных' : 'Нет связи'}</b></div>
      <div><small>Обновление</small><b>{data.safeMode ? 'Отключено' : stages[data.update ?? ''] ?? 'Нет данных'}</b></div>
    </div>
    <div class="pair"><b>Настройки</b><span>{config[health.primary]}</span></div>
    <div class="pair"><b>Резервная копия</b><span>{config[health.backup]}</span></div>
    {#if !restored && health.backup === 'valid' && (health.primary === 'invalid' || health.primary === 'missing')}
      {#if confirm}
        <p>Заменить основные настройки проверенной копией? Повреждённый файл останется на компьютере. Изменения вступят в силу после перезапуска.</p>
        <div class="actions">
          <Button disabled={!!pending} onclick={() => confirm = undefined}>Отмена</Button>
          <Button busy={pending === 'restore'} onclick={recover}>Подтвердить восстановление</Button>
        </div>
      {:else}
        <Button disabled={!!pending} onclick={recover}>Восстановить из копии…</Button>
      {/if}
    {:else if health.primary === 'future' || health.backup === 'future'}
      <p>Для этих настроек нужна более новая версия лаунчера. Файлы сохранены.</p>
    {:else if health.primary === 'invalid' || health.primary === 'unreadable'}
      <p>Проверьте доступ к файлам. Рабочей копии для восстановления нет.</p>
    {/if}
    <details>
      <summary>Игры и клиенты</summary>
      {#each Object.entries(clients) as [key, name]}
        <div class="pair"><span>{name}</span><span>{checks[data.clients[key as keyof typeof clients]]}</span></div>
      {/each}
      <small>Пути к игре и RAGE MP можно проверить в разделе «Игра» при обычном запуске.</small>
    </details>
    <details>
      <summary>Содержимое файла JSON</summary>
      <textarea aria-label="Содержимое отчёта" readonly value={snapshot.text}></textarea>
    </details>
    <small>В отчёте есть сведения о системе и коды последних операций. Пути, имена и тексты ошибок исключены. Автоматической отправки нет.</small>
  {/if}
  <div role="status">{pending === 'check' ? 'Проверяем компоненты…' : pending === 'restore' ? 'Проверяем копию…' : feedback}</div>
  <div class="actions">
    <Button disabled={!!pending} onclick={refresh}><Icon name="refresh-cw" />Обновить</Button>
    <Button variant="primary" disabled={!snapshot || !!pending || !!confirm || !!window.orbitPreview} onclick={save}><Icon name="download" />Сохранить отчёт…</Button>
  </div>
</div>

<style>
  .center { display:grid; gap:var(--space-3); min-width:0; color:var(--text); font-size:var(--type-body) }
  :global(#body) .center :global(.uiButton[data-variant=primary]) { background:var(--accent); color:var(--ink) }
  .isolated { max-width:700px; margin:auto; padding:var(--space-6) }
  @media (max-height:650px) {
    .isolated { padding:var(--space-3); gap:var(--space-2) }
  }
  .isolated :global(.uiButton),.isolated summary,.isolated textarea { scroll-margin-block:var(--space-3) }
  .safeHeading,.actions,.pair { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:var(--space-2) }
  h1 { font:700 var(--type-page) var(--font-display); margin:0 }
  .facts { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:var(--space-2) }
  .facts div { display:grid; gap:var(--space-1); padding:var(--space-3); background:var(--tile); border-radius:var(--control-radius); overflow-wrap:anywhere }
  small,p { color:var(--hint); line-height:1.5; margin:0 }
  details { border-top:1px solid var(--line); padding-top:var(--space-2); min-width:0 }
  summary { cursor:pointer; font-weight:600; padding:var(--space-1) }
  details .pair { padding:var(--space-2) var(--space-1) }
  textarea { width:100%; height:145px; resize:vertical; color:var(--text); background:var(--tile); border:1px solid var(--line); padding:var(--space-2) }
  [role=status]:empty { display:none }
  :global(body.isolated) { display:block; overflow:auto; background:var(--surface) }
  :global(body.isolated > :is(aside,header,main,footer)) { display:none }
</style>
