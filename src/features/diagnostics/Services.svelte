<script lang="ts">
  import { flushSync, onMount } from 'svelte'
  import { FEED_TIMEOUT_MS } from '../../app/manualRefresh'
  import { Button } from '../../components/ui'
  import type { ServiceCheck, Service, Result } from './model'

  let { check }: { check: ServiceCheck } = $props()
  let results = $state<Partial<Record<Service, boolean>>>({})
  let cancel: (() => void) | undefined
  const working = $derived(check.probes.some(probe => results[probe.key] === undefined))

  function run() {
    cancel?.()
    results = {}
    const pending = new Set(check.probes.map(probe => probe.key))
    const finish: Result = (key, ok) => {
      if (!pending.delete(key)) return
      flushSync(() => { results[key] = ok })
      if (!pending.size) cancel?.()
    }
    const stop = check.start(finish)
    // A retry must not join the expired request that produced "Нет ответа".
    const timer = setTimeout(() => {
      for (const key of pending) finish(key, false)
    }, FEED_TIMEOUT_MS)
    cancel = () => {
      clearTimeout(timer)
      pending.clear()
      stop()
    }
  }

  onMount(() => {
    run()
    return () => cancel?.()
  })
</script>

<p>Проверяем доступность источников данных лаунчера. Вход в игру не требуется.</p>
<div class="serviceList" aria-live="polite">
  {#each check.probes as probe (probe.key)}
    {const result = $derived(results[probe.key])}
    <div class="serviceRow" data-ok={result}>
      <b>{probe.label}</b>
      <small>{result === undefined ? 'Проверяем…' : result ? 'Доступно' : 'Нет ответа'}</small>
    </div>
  {/each}
</div>
<Button aria-disabled={working} onclick={() => { if (!working) run() }}>Проверить ещё раз</Button>
