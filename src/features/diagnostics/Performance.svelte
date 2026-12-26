<script lang="ts">
  import type { Diagnostic } from '../../bridge/ipc'
  import { duration, startupRows, webviewStatus } from './performance'

  let { data }: { data: Diagnostic['performance'] } = $props()
  let sample = $derived(data.resources)
</script>

<div class="performance">
  <b>Лаунчер и дочерние процессы WebView2</b>
  <dl><dt>WebView2</dt><dd>{webviewStatus(data)}</dd></dl>
  {#if sample?.status === 'measured'}
    <dl>
      <dt>Процессов</dt><dd>{sample.processes}</dd>
      <dt>Частная выделенная память</dt><dd>{sample.privateMiB.toLocaleString('ru')} МиБ</dd>
      <dt>ЦП за {duration(sample.intervalMs)}</dt><dd>{sample.cpuPercent.toLocaleString('ru')} %</dd>
    </dl>
    <p>Загрузка ЦП учитывает все логические процессоры. Часть выделенной памяти может находиться на диске.</p>
  {:else if sample?.status === 'unavailable'}
    <p>Не удалось измерить ЦП и память. Состав процессов мог измениться или Windows ограничила доступ. Повторите замер кнопкой «Обновить».</p>
  {:else}
    <p>Нажмите «Обновить», чтобы один раз измерить нагрузку на ЦП и расход памяти.</p>
  {/if}
  <dl class="start">
    <dt><b>До готовности оболочки</b></dt><dd><b>{duration(data.shellReadyMs)}</b></dd>
    {#each startupRows(data) as row}
      <dt>{row.name}</dt><dd>{duration(row.ms)}</dd>
    {/each}
  </dl>
  <p>От входа в приложение, включая ожидание в трее и чтение соглашения. Время запуска процесса Windows сюда не входит.</p>
  <dl><dt>Сбор отчёта</dt><dd>{duration(data.checkMs)}</dd></dl>
</div>

<style>
  .performance { display:grid; gap:var(--space-2); padding:var(--space-2) var(--space-1); font-size:13px }
  dl { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:var(--space-1) var(--space-2); margin:0 }
  .start { border-block-start:1px solid var(--line); padding-block-start:var(--space-3) }
  dd { margin:0; text-align:right; font-variant-numeric:tabular-nums }
  p { color:var(--hint); margin:0; font-size:var(--type-control); line-height:1.5 }
</style>
