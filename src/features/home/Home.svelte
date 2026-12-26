<script lang="ts">
  import { onMount } from 'svelte'
  import { projectRefresh } from '../../app/manualRefresh'
  import { prepareBanners } from './preload'
  import { Icon } from '../../components/ui'
  import { clean, stamp } from '../../core/format.ts'
  import Snow from '../../app/Snow.svelte'
  import { loadCover } from '../news/media'
  import { mediaVisible } from '../news/visibility'
  import Thumbnail from '../news/Thumbnail.svelte'
  import Artwork from '../news/Artwork.svelte'
  import type { HomeModel } from './index'
  import { bindBanner, bindFreshStrip } from './gestures'

  let { model }: { model: HomeModel } = $props()
  const items = $derived(model.items.slice(0,4))
  const pages = $derived(items.length === 2 ? [...items, ...items] : items)
  let hero = $state<HTMLDivElement>()
  let dots = $state<HTMLDivElement>()
  let strip = $state<HTMLDivElement>()
  let sliding: ReturnType<typeof bindBanner> | undefined
  let selected = $state<number>()
  let prepared = $state<number>()
  let incoming = $state<number>()
  const active = $derived(selected ?? model.initial)
  const current = $derived(items.length ? active % items.length : 0)
  let ready = $state.raw(new Map<string, string | undefined>())
  export function covers(next: Map<string, string | undefined>) {
    if (ready.size === next.size && [...next].every(([id, url]) => ready.has(id) && ready.get(id) === url)) return
    ready = next
  }
  export function slide(index: number, step?: number) { sliding?.goToSlide(index, step) }

  let suspended = false
  $effect(() => {
    if (!$mediaVisible) {
      model.suspend()
      prepared = undefined
      incoming = undefined
      suspended = true
      return
    }
    if (suspended && items.length) {
      suspended = false
      queueMicrotask(() => { if (hero?.isConnected) model.prepare(current) })
    }
    if (items.length > 1 && incoming === undefined) {
      return prepareBanners(pages.length, active, slot => {
        prepared = slot
        if (slot !== undefined) model.prepare(slot % items.length)
      })
    }
    return undefined
  })

  function rotate(event: AnimationEvent) {
    if (event.animationName !== 'bannerTime' || !hero?.isConnected || document.hidden ||
        document.body.classList.contains('asleep') || hero.classList.contains('sliding') ||
        event.target !== dots?.children[current]) return
    slide((current + 1) % items.length, 1)
  }

  onMount(() => {
    if (items.length < 2 || !hero || !dots || !strip) return
    sliding = bindBanner(hero, items.length, model.initial, slot => {
      selected = slot
      prepared = undefined
      incoming = undefined
      const index = slot % items.length
      model.changed(index)
      model.prepare(index)
      if (dots?.contains(document.activeElement))
        dots.querySelectorAll('button')[index]?.focus({ preventScroll:true })
    }, slot => {
      // Keep the outgoing artwork until the track settles, even on a direct jump.
      if (!$mediaVisible || slot === active) {
        incoming = undefined
        return
      }
      incoming = slot
      if (slot !== prepared) model.prepare(slot % items.length)
      prepared = undefined
    })
    bindFreshStrip(strip)
    strip.scrollLeft = model.left
    return () => sliding?.destroy()
  })
</script>

{#if !items.length}
  <div class={['headline', model.error ? 'offlineHero' : 'waiting']} data-feed={model.feed}>
    <h1 class="sectionTitle" aria-live="polite" title={!$projectRefresh && model.error || undefined}>
      {$projectRefresh ? 'Обновляем новости…' : model.error ? 'Не удалось загрузить новости' : 'Загружаем новости…'}
    </h1>
    {#if model.error}
      <button id="retryHome" onclick={model.retry} aria-disabled={$projectRefresh} aria-busy={$projectRefresh}>
        <Icon name="refresh-cw" />Повторить
      </button>
    {/if}
  </div>
{:else}
  <!-- Scrollable region handles left/right keys via bindBanner. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div bind:this={hero} class="headline" data-feed={model.feed} role="region"
    aria-label="Новости проекта. Листайте стрелками влево и вправо" tabindex={items.length > 1 ? 0 : undefined}>
    <div class="bannerTrack">
      {#each pages as pick, position}
        <div class="bannerPage">
          <div class="bannerArt" data-article={pick.id}>
            {#if $mediaVisible && pick.image}
              <!-- Reuse the fresh-strip thumbnail while the article or video poster is pending. -->
              <img alt="" data-preview decoding="async" referrerpolicy="no-referrer"
                {@attach image => loadCover(image, pick, true)} />
            {/if}
            {#if $mediaVisible && ready.has(pick.id) && (position === active || position === (incoming ?? prepared))}
              <Artwork article={pick} video={ready.get(pick.id)} />
            {/if}
          </div>
          {#if position === active || position === incoming}
            <Snow />
          {/if}
          <b>{model.saved ? 'Сохранено · ' : 'Новости, '}{stamp(pick.date)}</b>
          <h1 title={clean(pick.title)}>{clean(pick.title)}</h1>
          <button class="read" onclick={() => model.open(pick)}>Читать новость<Icon name="arrow-up-right" /></button>
        </div>
      {/each}
    </div>
    {#if items.length > 1}
      {#each [-1,1] as step}
        <button class="bannerEdge" data-side={step < 0 ? 'left' : 'right'}
          aria-label={step < 0 ? 'Предыдущая новость' : 'Следующая новость'}
          onclick={() => sliding?.advance(step)}>
          <Icon name={step < 0 ? 'chevron-left' : 'chevron-right'} />
        </button>
      {/each}
    {/if}
    <div class={['dots',{timed: items.length > 1}]} bind:this={dots} onanimationend={rotate}>
      {#each items as item, i}
        <button aria-pressed={i === current} aria-label={clean(item.title)} class={{current:i === current}}
          onclick={() => slide(i)}></button>
      {/each}
    </div>
  </div>
  {#if items.length > 1}
    <div class="line"><h2>Свежее</h2><button onclick={model.all}>Все новости<Icon name="chevron-right" /></button></div>
    <div class="fresh" role="region" aria-label="Свежие новости" bind:this={strip}>
      <!-- Keep the strip stable during autoplay. The lead story opens the carousel. -->
      {#each model.items.slice(1) as item}
        <button onclick={() => model.open(item)} title={clean(item.title)}>
          <Thumbnail article={item} />
          <div>{clean(item.title)}<small>{stamp(item.date)}</small></div>
        </button>
      {/each}
    </div>
  {/if}
{/if}
