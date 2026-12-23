<script lang="ts">
  import { flushSync } from 'svelte'
  import { disclaimer, launcherName, launcherTitle, projectStatus } from '../../domain/identity.ts'
  import { Icon } from '../../components/ui'
  import type { DocumentId, Prompt } from './documents'
  import Reader from './Reader.svelte'
  import Skyline from '../../branding/Skyline.svelte'

  let { prompt, openDocument }: { prompt: Prompt; openDocument: (key: DocumentId) => void } = $props()
  const terms = $derived(prompt.kind === 'terms')
  const reader = $derived(prompt.kind === 'documents')
  const install = $derived(prompt.kind === 'direct' ? prompt.install : undefined)
  const title = $derived(terms ? 'Перед началом работы' : reader ? 'Документы'
    : install?.repair ? 'Восстановить RAGE MP?' : install ? 'Установить RAGE MP?' : 'Прямой запуск')
  const label = $derived(terms ? projectStatus + ' проект' : reader ? launcherTitle
    : install ? install.server + ' · GTA V ' + install.edition : 'RAGE Multiplayer')

  let panel: HTMLDialogElement
  let checked = $state(true)
  let busy = $state(false)
  let failed = $state(false)
  export function element() { return panel }
  function close() {
    if (busy) return
    if (prompt.kind === 'terms') prompt.exit()
    else panel.close()
  }
  async function confirm() {
    if (prompt.kind !== 'terms' || !checked || busy) return
    busy = true
    failed = false
    try {
      await prompt.accept()
      panel.close()
      prompt.accepted()
    } catch {
      flushSync(() => { failed = true; busy = false })
      const retry = panel.querySelector<HTMLButtonElement>('.legalPrimary')
      retry?.focus({ preventScroll: true })
      retry?.scrollIntoView({ block: 'end' })
    }
  }
</script>

{#snippet point(icon: string, name: string, description: string)}
  <div class="legalPoint">
    <Icon name={icon} /><div><b>{name}</b><p>{description}</p></div>
  </div>
{/snippet}

<dialog bind:this={panel} aria-label={title} oncancel={e => { e.preventDefault(); close() }}
  class={['legalPanel', terms ? 'legalWelcome legalFirst' : reader ? 'legalReader' : 'legalDirect']}>
  <div class="legalHeading" tabindex="-1">
    {#if terms}<Skyline />{/if}
    <Icon name={terms ? 'shield-check' : reader ? 'scroll-text' : 'gamepad-2'} />
    <div><small>{label}</small><h2>{title}</h2></div>
    {#if !terms}<button class="legalClose" aria-label="Закрыть" onclick={close}><Icon name="x" /></button>{/if}
  </div>
  {#if prompt.kind === 'documents'}
    <Reader initial={prompt.key} {close} />
  {:else if prompt.kind === 'terms'}
    <p class="legalLead">{launcherName} — независимый проект. {disclaimer}</p>
    {@render point('triangle-alert', 'Риск для игрового аккаунта',
      'Сторонние программы могут привести к ограничению доступа или блокировке аккаунта. Решение принимает администрация сервиса.')}
    {@render point('lock', 'Безопасность аккаунта',
      'Лаунчер не запрашивает и не хранит пароль. Вход в личный кабинет открывается на gta5rp.com в браузере.')}
    <div class="legalLinks">
      {#each ([['terms', 'scroll-text', 'Соглашение'], ['privacy', 'shield-check', 'Конфиденциальность'], ['rights', 'award', 'Права и лицензии']] as const) as [key, glyph, name]}
        <button class="legalLink" onclick={() => openDocument(key)}><Icon name={glyph} />{name}</button>
      {/each}
    </div>
    <label class="legalChoice">
      <input type="checkbox" {checked} disabled={busy}
        onchange={event => flushSync(() => { checked = event.currentTarget.checked })} />
      <span>Я принимаю пользовательское соглашение</span>
    </label>
    <p class="legalError" hidden={!failed} role="alert">Не удалось сохранить выбор. Проверьте доступ к локальным данным и повторите.</p>
    <div class="legalActions">
      <button class="legalPlain" disabled={busy} onclick={close}>Выйти</button>
      <button class="legalPrimary" disabled={!checked || busy} aria-busy={busy} onclick={confirm}>{busy ? 'Сохраняем…' : 'Принять и продолжить'}</button>
    </div>
  {:else}
    {const direct = $derived(prompt)}
    {#if install}
      <p class="legalLead">{install.repair
        ? 'Файлы RAGE MP неполные или загрузчик не прошёл проверку. Скачаем и проверим новый загрузчик в отдельной папке. Старая папка останется без изменений. Может потребоваться повторная загрузка ресурсов.'
        : 'Проверим установщик RAGE MP. Если его нет, скачаем с сервера RAGE MP. Клиент продолжит установку и подключение.'}</p>
      {@render point('download', 'Общие файлы GTA5RP', 'Для первого входа может потребоваться несколько десятков гигабайт. Файлы подходят для всех серверов проекта.')}
    {/if}
    {@render point('shield-check', 'Подтверждение Windows', 'RAGE MP запускает updater.exe с правами администратора. Windows может показать неизвестного издателя.')}
    <p class="legalLead">Лаунчер передаст RAGE MP адрес и порт выбранного сервера, пути к игре и клиенту. Настройки могут сохраниться после игры. Пароли не меняются.</p>
    {@render point('triangle-alert', 'Проверьте правила сервера',
      'Разрешение на такой способ входа не подтверждено. Возможны ограничения аккаунта.')}
    <div class="legalActions">
      <button class="legalPlain" onclick={close}>Отмена</button>
      {#if install}
        <button class="legalPlain" onclick={() => { close(); direct.pick() }}>
          {install.repair ? 'Выбрать другую папку' : 'Уже установлен'}
        </button>
      {/if}
      <button class="legalPrimary" onclick={() => { close(); direct.proceed() }}>
        {install?.repair ? 'Восстановить и играть' : install ? 'Установить и играть' : 'Продолжить через RAGE MP'}
      </button>
    </div>
  {/if}
</dialog>
