<script lang="ts">
  import { Button, Icon } from '../../components/ui'
  import { capacity, percent, type Machine } from './model'

  let { machine }: { machine: Machine } = $props()
  const data = $derived(machine.data)
  const titles = [
    'Ниже минимальных требований',
    'По доступным данным — минимальный уровень',
    'По доступным данным — рекомендуемый уровень',
  ]
  const grades = ['Ниже минимума', 'Минимум', 'Рекомендуемый']
  const memory = $derived(capacity(data?.available, data?.usable))
  const storage = $derived(capacity(data?.disk?.free, data?.disk?.total))
  let failed = $state(false)
  let busy = $state(false)

  async function refresh() {
    if (busy) return
    failed = false
    busy = true
    try { await machine.refresh() }
    catch { failed = true }
    finally { busy = false }
  }
</script>

{#snippet meter(label: string, usage: number | null, info: string, tone: string)}
  {const value = $derived(percent(usage))}
  <div class="meter">
    <div class="gauge" style:--tone={value !== null && value >= 90 ? 'var(--warn)' : tone}
      style:--remaining={100 - (value ?? 0)}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="27" /><circle cx="32" cy="32" r="27" pathLength="100" />
      </svg>
      <b>{value === null ? '—' : value + '%'}</b>
    </div>
    <div><b>{label}</b><small>{info}</small></div>
  </div>
{/snippet}

{#snippet status(label: string, ok: boolean, missing: string)}
  <span class={{ missing: data?.scanned && !ok }}>
    {#if data?.scanned}<Icon name={ok ? 'circle-check' : 'circle-alert'} />{/if}
    {label}<small>{!data?.scanned ? 'Проверяем…' : ok ? 'Установлено' : missing}</small>
  </span>
{/snippet}

{#if !data}
  <div class="pcHead">
    <small role="status">Данные об оборудовании ещё не получены.</small>
    <Button {busy} onclick={refresh}><Icon name="refresh-cw" />{busy ? 'Проверяем…' : 'Обновить'}</Button>
  </div>
{:else}
  <div class="pcHead">
    <Icon name={!data.scanned ? 'info' : data.tier ? 'circle-check' : 'circle-alert'} />
    <div>
      <small>GTA V {data.edition} · Оценка оборудования</small>
      <b class="verdict">{!data.scanned ? 'Проверяем игру и RAGE MP…'
        : data.tier == null ? 'Нужна дополнительная проверка' : titles[data.tier]}</b>
    </div>
    <Button {busy} onclick={refresh}><Icon name="refresh-cw" />{busy ? 'Проверяем…' : 'Обновить'}</Button>
  </div>
  <div class="pcStatus" role="status">
    {@render status('GTA V ' + data.edition, data.installed, 'Не найдено')}
    {@render status('RAGE MP', data.rage, data.rageRepair ? 'Нужно восстановление' : 'Установка при запуске')}
  </div>
  <div class="meters">
    {@render meter('Процессор', data.usage, 'Текущая нагрузка', 'var(--accent)')}
    {@render meter('Память', memory.usage, memory.info, 'var(--meter-memory)')}
    {@render meter('Диск ' + (data.disk?.drive || ''), storage.usage, storage.info, 'var(--good)')}
  </div>
  <div class="spec labels">
    <small>Компонент</small><small>Ваш компьютер</small><small>Рекомендовано</small><small>Уровень</small>
  </div>
  <div class="specs">
    {#each data.rows as [glyph, name, value, level, target] (name)}
      <div class="spec">
        <div class="specLabel"><Icon name={glyph} /><span>{name}</span></div>
        <b>{value || 'Нет данных'}</b>
        <small>{target}</small>
        <span class="grade" data-level={String(level)}>{level == null ? 'Уточнить' : grades[level]}</span>
      </div>
    {/each}
  </div>
  {#if data.scanned && data.advice.length}
    <div class="pcAdvice"><Icon name="info" /><div>{data.advice.join(' ')}</div></div>
  {/if}
  <div class="pcFoot">
    <small>Оценка по моделям компонентов. Загрузка на диаграммах не влияет на уровень.</small>
    <Button variant="quiet" onclick={machine.requirements}>Требования Rockstar<Icon name="external-link" /></Button>
  </div>
{/if}
{#if failed}<small role="alert">Не удалось обновить данные. Повторите проверку.</small>{/if}
