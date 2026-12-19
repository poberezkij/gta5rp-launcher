<script lang="ts">
  import { Button, Icon } from '../../components/ui'
  import { percent, type Machine } from './model'

  let { machine }: { machine: Machine } = $props()
  const data = $derived(machine.data)
  const titles = [
    'Ниже минимальных требований',
    'ПК соответствует минимальным требованиям',
    'ПК соответствует рекомендуемым требованиям',
  ]
  const grades = ['Ниже минимума', 'Минимум', 'Рекоменд.']
  const free = (n: number) => 'Свободно ' + n.toLocaleString('ru', { maximumFractionDigits: 1 }) + ' ГБ'
  let busy = $state(false)

  async function refresh() {
    busy = true
    try { await machine.refresh() }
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

{#snippet status(label: string, ok: boolean)}
  <span class={{ missing: !ok }}>
    <Icon name={ok ? 'circle-check' : 'circle-alert'} />{label}<small>{ok ? 'Установлено' : 'Не найдено'}</small>
  </span>
{/snippet}

{#if !data}
  <small role="status">Проверяем оборудование…</small>
{:else}
  <div class="pcHead">
    <Icon name={data.tier ? 'circle-check' : 'circle-alert'} />
    <div>
      <small>GTA V {data.edition} · Оценка оборудования</small>
      <b class="verdict">{data.tier == null ? 'Нужна дополнительная проверка' : titles[data.tier]}</b>
    </div>
    <Button {busy} onclick={refresh}><Icon name="refresh-cw" />{busy ? 'Проверяем…' : 'Обновить'}</Button>
  </div>
  <div class="pcStatus">
    {@render status('GTA V ' + data.edition, data.installed)}
    {@render status('RAGE MP', data.rage)}
  </div>
  <div class="meters">
    {@render meter('Процессор', data.usage, 'Текущая нагрузка', 'var(--accent)')}
    {@render meter('Память', data.usable ? 100 * (1 - data.available / data.usable) : null,
      data.usable ? free(data.available) : 'Нет данных', 'var(--meter-memory)')}
    {@render meter('Диск ' + (data.disk?.drive || ''), data.disk?.total ? 100 * (1 - data.disk.free / data.disk.total) : null,
      data.disk ? free(data.disk.free) : 'Нет данных', 'var(--good)')}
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
  <div class="pcAdvice"><Icon name="circle-alert" /><div>{data.advice.join(' ')}</div></div>
  <div class="pcFoot">
    <small>Оценка по моделям компонентов. Загрузка на диаграммах не влияет на уровень.</small>
    <Button variant="quiet" onclick={machine.requirements}>Требования Rockstar<Icon name="external-link" /></Button>
  </div>
{/if}
