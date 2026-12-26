<script lang="ts">
  import { flushSync, onMount, untrack } from 'svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import { projectRefresh } from '../../app/manualRefresh'
  import { Button, ErrorState, Icon, Input } from '../../components/ui'
  import { newsMatches } from '../../domain/feed.ts'
  import { clean, stamp } from '../../core/format.ts'
  import { hasCover } from './media'
  import type { Article, ReaderModel, Story } from './model'
  import Artwork from './Artwork.svelte'
  import Thumbnail from './Thumbnail.svelte'

  let { model }: { model: ReaderModel } = $props()
  let article = $state.raw(untrack(() => model.items.find(row => row.id === model.selected) ?? model.items[0]))
  let story = $state.raw<Story>()
  const read = new SvelteSet(untrack(() => model.read))
  let query = $state('')
  let playing = $state('')
  const clips = $derived(story?.video ? [story.video, ...(story.moreVideos ?? [])] : [])
  let list = $state<HTMLDivElement>()
  let pane = $state<HTMLElement>()
  const hits = $derived(model.items.map(item => newsMatches(item.title, query)))

  function display(next: Story) {
    story = next
    if (playing && !clips.includes(playing)) stop()
    if (article && (next.lines?.length || next.video) && !read.has(article.id)) {
      read.add(article.id)
      model.markRead(article.id)
    }
  }

  onMount(() => {
    if (!article) return
    display(model.select(article.id))
    list?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
  })

  export function refresh(id: string, value: Story) {
    if (article?.id === id) display(value)
  }
  export function stop() { playing = '' }

  function select(item: Article) {
    if (item.id === article?.id) return
    flushSync(() => {
      article = item
      stop()
      display(model.select(item.id))
    })
    if (pane) pane.scrollTop = 0
  }

  function retry() {
    if (!article || story?.loading) return
    const next = model.retry(article.id)
    // Keep the retry control mounted while the model clears its failed excerpt.
    display({ ...next, lines: next.lines ?? story?.lines })
  }

  function zoom() {
    const image = pane?.querySelector<HTMLImageElement>('img.loaded')
    if (article && image?.naturalWidth) model.zoom(image, clean(article.title))
  }

  function navigateNews(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || !list) return
    const input = list.parentElement?.querySelector('input')
    const fromSearch = event.target === input
    if (event.key === 'Escape' && query && input) {
      event.preventDefault()
      input.value = ''
      input.dispatchEvent(new Event('input'))
      input.focus()
      return
    }
    const key = event.key
    if (fromSearch && key === 'Enter') {
      event.preventDefault()
      list.querySelector<HTMLButtonElement>('button:not([hidden])')?.click()
      return
    }
    if (!['ArrowDown', 'ArrowUp'].includes(key) && (fromSearch || !['Home', 'End'].includes(key))) return
    const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>('button:not([hidden])'))
    const index = buttons.findIndex(button => button === event.target)
    const next = key === 'Home' ? 0 : key === 'End' ? buttons.length - 1
      : key === 'ArrowDown' ? index + 1 : fromSearch ? buttons.length - 1 : index - 1
    event.preventDefault()
    if (next === -1) input?.focus()
    else buttons[next]?.focus()
  }

  function search(field: HTMLLabelElement) {
    const input = field.querySelector('input')!
    const filter = () => {
      flushSync(() => { query = input.value })
      if (list) list.scrollTop = 0
    }
    input.addEventListener('input', filter)
    return () => input.removeEventListener('input', filter)
  }
</script>

<div class="line newsHeading">
  {#if article}<h2>{model.title}</h2>{:else}<h1 class="sectionTitle">{model.title}</h1>{/if}
  <button aria-label="Все новости" title="Все новости" onclick={() => model.open('news')}>
    <span>Все новости</span><Icon name="arrow-up-right" />
  </button>
</div>
{#if article}
  <div class="newsReader" data-feed={model.feed} data-issue={model.issue} data-selected={article.id}>
    <div class="newsIndex">
      <label class="newsSearch" {@attach search}>
        <Icon name="search" />
        <Input type="search" label="Поиск по заголовку" placeholder="Поиск по заголовку"
          onkeydown={navigateNews} />
      </label>
      <div class="newsList" bind:this={list}>
        {#each model.items as item, i}
          <button data-id={item.id} aria-pressed={article.id === item.id} hidden={!hits[i]}
            onkeydown={navigateNews} onclick={() => select(item)} title={clean(item.title)}>
            <Thumbnail article={item} />
            <div><b>{clean(item.title)}</b><small>{stamp(item.date)}</small></div>
            {#if read.has(item.id)}<span class="readMark" role="img" aria-label="Прочитано"><Icon name="check" /></span>{/if}
          </button>
        {/each}
      </div>
      <span class="emptyNews" hidden={hits.includes(true)} role="status">Ничего не найдено</span>
    </div>
    <article class="newsStory" bind:this={pane} aria-labelledby="storyTitle">
      {#key article.id}
        <div class="newsColumn" data-id={article.id}>
          <div class="line">
            <time class="storyDate" datetime={article.date.slice(0, 10)}>{stamp(article.date)}</time>
            <button class="zoomCover" aria-label="Увеличить обложку на весь экран" onclick={zoom}>Увеличить</button>
            <button onclick={() => article && model.open(article.id)}>На сайте<Icon name="arrow-up-right" /></button>
          </div>
          <h1 id="storyTitle" tabindex="-1">{clean(article.title)}</h1>
          {#if story?.video}
            {#if clips.length > 1}
              <div class="movieList" role="group" aria-label="Видео в публикации">
                {#each clips as id, i}
                  <button aria-pressed={playing === id} onclick={() => { playing = id }}>
                    <Icon name="play" /> Видео {i + 1}
                  </button>
                {/each}
              </div>
            {/if}
            {#if playing}
              <iframe title={clean(article.title)} allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                sandbox="allow-scripts allow-same-origin allow-presentation"
                referrerpolicy="strict-origin-when-cross-origin"
                src={'https://www.youtube-nocookie.com/embed/' + playing + (model.preview ? '?autoplay=0' : '?autoplay=1&playsinline=1')}></iframe>
            {:else}
              <button class="newsMovie" aria-label={'Смотреть видео на YouTube · ' + clean(article.title)}
                onclick={() => { playing = clips[0] ?? '' }}>
                <div class="movieCover"><Artwork {article} video={story.video} movie /></div>
                <span><Icon name="youtube" /><b>Смотреть видео</b></span>
              </button>
            {/if}
          {:else if !story?.lines && hasCover(article)}
            <div class="waiting"></div>
          {:else if hasCover(article)}
            <button class="articleCover" aria-label="Открыть изображение" onclick={zoom}>
              <Artwork {article} />
            </button>
          {/if}
          <div class="newsText">
            {#if story?.truncated}
              <div class="storyStatus" role="status">
                <Icon name="info" /><span>Показана только часть публикации.</span>
                <button onclick={() => article && model.open(article.id)}>
                  Читать полностью на сайте<Icon name="arrow-up-right" />
                </button>
              </div>
            {/if}
            {#if story?.cached}
              <div class="storyStatus">
                <Icon name="info" /><span role="status">{story.loading ? 'Обновляем публикацию…' : 'Сохранённая копия · сайт недоступен'}</span>
                <Button aria-disabled={story.loading} onclick={retry}>
                  <Icon name="refresh-cw" />Обновить
                </Button>
              </div>
            {/if}
            {#if !story?.lines}
              <p role="status" class="waiting">Загружаем публикацию…</p>
            {:else if story.lines.length === 0 && !story.video}
              <ErrorState text="Описание недоступно." {retry}
                pending={story.loading ? 'Загружаем публикацию…' : undefined} />
            {:else}
              {#each story.lines as line}<p>{line}</p>{/each}
            {/if}
          </div>
        </div>
      {/key}
    </article>
  </div>
{:else if model.unavailable}
  <ErrorState text="Не удалось загрузить новости" retry={projectRefresh.start} retryId="retryNews"
    pending={$projectRefresh ? 'Обновляем новости…' : undefined} />
{:else}
  <p role="status" class="waiting">Загрузка…</p>
{/if}

<style>
  .movieList { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:12px }
  .movieList button { gap:6px; padding:8px 12px; background:var(--tile); border-radius:var(--radius) }
  .movieList button[aria-pressed=true] { color:var(--accentText); background:var(--soft) }
</style>
