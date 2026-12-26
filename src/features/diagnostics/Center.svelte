<script module lang="ts">
  // The native sampler is exclusive. A closed dialog may still own it.
  let previousCheck = Promise.resolve()
</script>

<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { Button, Icon } from '../../components/ui'
  import { invoke } from '../../core/runtime'
  import { parseDiagnostic, type Diagnostic } from '../../bridge/ipc'
  import Performance from './Performance.svelte'
  import { recommendations, serverCheck, summary } from './performance'
  import { checks, clipboardSummary } from './summary'

  let { isolated = false, temporary = false }: { isolated?: boolean; temporary?: boolean } = $props()
  const clients = { legacy: 'GTA V Legacy', enhanced: 'GTA V Enhanced', rage: 'RAGE MP', updater: 'Обновление RAGE MP', steam: 'Steam', epic: 'Epic Games', rockstar: 'Rockstar' }
  const config = { valid: 'В порядке', missing: 'Нет файла', future: 'Новая версия', unreadable: 'Нет доступа', invalid: 'Повреждён' }
  const stages: Record<string, string> = { updateChecked: 'Проверено', updateError: 'Ошибка проверки', installError: 'Ошибка установки',
    verifying: 'Проверка пакета', installing: 'Установка', restarting: 'Перезапуск',
    verified: 'Пакет проверен', deferred: 'Отложено', downloading: 'Загрузка', downloadCancelled: 'Отменено' }
  let snapshot = $state.raw<{ id: string; text: string; data: Diagnostic }>()
  let pending = $state<'check' | 'restore' | 'save' | 'copy' | ''>('check')
  let manualCopy = $state('')
  let field = $state<HTMLTextAreaElement>()
  let status: HTMLDivElement
  let feedback = $state('')
  let confirm = $state<string>()
  let restored = $state(false)
  let disposed = false

  function release(id: string) {
    void invoke('diagnostic_close', { id }).catch(() => {})
  }
  async function refresh(manual = false) {
    if (manual && pending) return
    pending = 'check'
    confirm = undefined
    manualCopy = ''
    feedback = ''
    if (snapshot) release(snapshot.id)
    try {
      const check = previousCheck.then(() => disposed ? undefined : invoke('diagnostic_report', { measure: true }))
      previousCheck = check.then(() => {}, () => {})
      const result = await check
      if (!result) return
      if (disposed) return release(result.id)
      try {
        const data = parseDiagnostic(result.text)
        snapshot = { ...result, data }
        if (data.performance.resources?.status !== 'measured')
          feedback = 'Замер ресурсов недоступен. Повторите попытку.'
        else if (manual) feedback = 'Сводка обновлена. ' + summary(data.performance)
      } catch {
        snapshot = undefined
        release(result.id)
        feedback = 'Не удалось прочитать отчёт. Повторите проверку.'
      }
    } catch { snapshot = undefined; feedback = 'Проверка недоступна. Попробуйте ещё раз.' }
    finally { pending = '' }
  }
  onMount(() => {
    void refresh()
    return () => {
      disposed = true
      if (snapshot && pending !== 'check') release(snapshot.id)
    }
  })
  async function copy() {
    if (!snapshot || pending || confirm) return
    pending = 'copy'
    feedback = manualCopy = ''
    const text = clipboardSummary(snapshot.data)
    try {
      await navigator.clipboard.writeText(text)
      feedback = 'Сводка скопирована.'
    } catch {
      if (disposed) return
      manualCopy = text
      feedback = 'Нажмите Ctrl+C, чтобы скопировать выделенную сводку.'
      await tick()
      field?.focus()
      field?.select()
    } finally { pending = '' }
  }
  async function save() {
    if (!snapshot || pending || confirm || window.orbitPreview) return
    pending = 'save'
    feedback = ''
    try {
      feedback = await invoke('diagnostic_save', { id: snapshot.id }) ? 'Отчёт сохранён на компьютере.' : 'Сохранение отменено.'
    } catch { feedback = 'Не удалось сохранить отчёт. Обновите сводку и выберите новое имя файла .json.' }
    finally { pending = '' }
  }
  function offerRecovery() {
    if (pending) return
    if (confirm) confirm = undefined
    else void recover()
  }
  async function recover() {
    if (!snapshot || pending) return
    const completing = !!confirm
    pending = 'restore'
    feedback = ''
    try {
      if (confirm) {
        await invoke('settings_restore', { token: confirm })
        if (disposed) return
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
    if (completing) {
      await tick()
      if (!disposed && document.activeElement === document.body) status.focus()
    }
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
    {const advice = $derived(recommendations(data))}
    <div class="facts">
      <div><Icon name="monitor" /><small>Лаунчер</small><b>{data.version}</b></div>
      <div><Icon name="server" /><small>Серверы</small><b>{serverCheck(data).label}</b></div>
      <div><Icon name="download" /><small>Обновление</small><b>{data.safeMode ? 'Отключено' : stages[data.update ?? ''] ?? 'Нет данных'}</b></div>
    </div>
    <div class="pair"><b>Настройки</b><span data-state={health.primary}>{config[health.primary]}</span></div>
    <div class="pair"><b>Резервная копия</b><span data-state={health.backup}>{config[health.backup]}</span></div>
    {#if !restored && health.backup === 'valid' && (health.primary === 'invalid' || health.primary === 'missing')}
      {#if confirm}
        <p>Заменить основные настройки проверенной копией? Повреждённый файл останется на компьютере. Изменения вступят в силу после перезапуска.</p>
      {/if}
      <div class="actions">
        <Button aria-disabled={!!pending} onclick={offerRecovery}>{confirm ? 'Отмена' : 'Восстановить из копии…'}</Button>
        {#if confirm}
          <Button aria-disabled={!!pending} onclick={recover}>Подтвердить восстановление</Button>
        {/if}
      </div>
    {:else if health.primary === 'future' || health.backup === 'future'}
      <p>Для этих настроек нужна более новая версия лаунчера. Файлы сохранены.</p>
    {:else if health.primary === 'unreadable' || health.backup === 'unreadable'}
      <p>Лаунчеру не удалось прочитать файл настроек или копию. Проверьте доступ к файлам и обновите сводку.</p>
    {:else if health.primary === 'invalid'}
      <p>Рабочей копии для восстановления нет. Проверьте файлы настроек.</p>
    {/if}
    {#if advice.length}
      <details>
        <summary>Что проверить <span>{advice.length}</span></summary>
        <ul>{#each advice as item}<li>{item}</li>{/each}</ul>
      </details>
    {/if}
    <details>
      <summary>Запуск и ресурсы <span>{summary(data.performance)}</span></summary>
      <Performance data={data.performance} />
    </details>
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
    <small>Сводка содержит результаты проверок. В файле также есть данные о системе и коды операций. Ничего не отправляется автоматически.</small>
  {/if}
  {#if manualCopy}
    <textarea aria-label="Сводка для копирования" aria-describedby="diagnosticStatus" bind:this={field} readonly value={manualCopy}></textarea>
  {/if}
  <div id="diagnosticStatus" role="status" tabindex="-1" bind:this={status}>{pending === 'check' ? 'Измеряем нагрузку и проверяем компоненты…' : pending === 'restore' ? 'Проверяем копию…' : feedback}</div>
  <div class="actions">
    <Button aria-disabled={!!pending} onclick={() => refresh(true)}><Icon name="refresh-cw" />Обновить</Button>
    <Button disabled={!snapshot || !!confirm || !!window.orbitPreview} aria-disabled={!!pending || undefined} onclick={save}>Сохранить отчёт…</Button>
    <Button variant="primary" disabled={!snapshot || !!confirm} aria-disabled={!!pending || !snapshot || !!confirm} onclick={copy}>Скопировать сводку</Button>
  </div>
</div>

<style>
  .center { display:grid; gap:var(--space-3); min-width:0; color:var(--text); font-size:var(--type-body) }
  .isolated { max-width:780px; margin:auto; padding:var(--space-6) }
  @media (max-height:650px) {
    .isolated { padding:var(--space-3); gap:var(--space-2) }
  }
  .isolated :global(.uiButton),.isolated summary,.isolated textarea { scroll-margin-block:var(--space-3) }
  .safeHeading,.actions,.pair { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:var(--space-2) }
  h1 { font:700 var(--type-page) var(--font-display); margin:0 }
  .facts { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:var(--space-2) }
  .facts div { display:grid; gap:var(--space-1); padding:var(--space-3); background:var(--tile); border-radius:var(--control-radius); overflow-wrap:anywhere }
  .facts div:first-child { background:var(--tint) }
  .facts :global(i) { justify-self:start; color:var(--accentText); margin-bottom:var(--space-1) }
  .facts b { font-size:var(--type-title); font-variant-numeric:tabular-nums }
  .pair [data-state] { display:flex; align-items:center; gap:7px; font-size:13px }
  .pair [data-state]::before { content:""; width:7px; height:7px; background:var(--hint); border-radius:50% }
  .pair [data-state=valid]::before { background:var(--good) }
  .pair :is([data-state=invalid],[data-state=unreadable])::before { background:var(--bad) }
  .center>details { min-width:0; background:var(--tile); border-radius:var(--control-radius); border:1px solid var(--line); padding:7px 12px }
  .center>details summary { display:flex; gap:8px; align-items:center; justify-content:space-between }
  summary span { margin-left:auto; color:var(--hint); font-size:var(--type-control); font-weight:500; text-align:right; font-variant-numeric:tabular-nums }
  ul { display:grid; gap:var(--space-2); padding-inline-start:var(--space-5); margin:var(--space-2) 0; line-height:1.45 }
  .actions :global([aria-disabled=true]) { cursor:wait; color:var(--hint) }
  .center>details summary::after { content:""; width:7px; height:7px; transform:rotate(45deg); border:solid currentColor; border-width:0 2px 2px 0; margin-bottom:3px }
  .center>details[open] summary::after { transform:rotate(225deg); margin-block:3px 0 }
  .center>details summary:hover { color:var(--accentText) }
  .center [role=alert] { padding:10px 12px; color:var(--text); background:var(--tint); border-left:3px solid var(--accent) }
  @media(max-height:700px) {
    .center { gap:var(--space-2) }
    .facts div { padding:9px 12px }
    .facts :global(i) { display:none }
    .facts b { font-size:14px }
    .center>details { padding-block:4px }
  }
  small,p { color:var(--hint); line-height:1.5; margin:0 }
  summary { cursor:pointer; font-weight:600; padding:var(--space-1) }
  details .pair { padding:var(--space-2) var(--space-1) }
  textarea { width:100%; height:145px; resize:vertical; color:var(--text); background:var(--tile); border:1px solid var(--line); padding:var(--space-2) }
  [role=status]:empty { display:none }
  :global(body.isolated) { display:block; overflow:auto; background:var(--surface) }
  :global(body.isolated > :is(aside,header,main,footer)) { display:none }
</style>
