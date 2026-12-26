<script lang="ts" module>
  const expanded = new Set<string>()
</script>

<script lang="ts">
  import { flushSync, onDestroy, untrack } from 'svelte'
  import { Button, Icon, Input } from '../../components/ui'
  import Snow from '../../app/Snow.svelte'
  import Logo from '../../branding/Logo.svelte'
  import Computer from '../diagnostics/Computer.svelte'
  import ThemePanel from './ThemePanel.svelte'
  import Field from './Field.svelte'
  import { panes, type PaneId, type SettingsModel } from './model'
  import { search, highlight } from './filter'

  let { initial }: { initial: SettingsModel } = $props()
  let model = $state.raw(untrack(() => initial))
  const groups = $derived(panes(model))
  let active = $state(untrack(() => model.pane))
  let value = $state(untrack(() => model.query))
  let panels: HTMLDivElement
  const query = $derived(value.trim().toLowerCase())
  const filtered = $derived(search(groups, query, model))
  const visited = new Set<PaneId>()
  let allBuilt = $state(untrack(() => !!model.query.trim()))

  function select(id: PaneId, text = '') {
    visited.add(active)
    flushSync(() => {
      active = id
      value = text
      if (text.trim()) allBuilt = true
    })
    update()
  }

  export function update(next?: SettingsModel) {
    if (next) {
      visited.add(active)
      flushSync(() => {
        model = next
        active = next.pane
        value = next.query
        if (value.trim()) allBuilt = true
      })
    }
    highlight(panels, query)
    model.display(active, value)
  }

  function remember(details: HTMLDetailsElement) {
    if (!details.isConnected || query) return
    if (details.open) expanded.add(details.id)
    else expanded.delete(details.id)
  }

  onDestroy(() => CSS.highlights?.delete('match'))
</script>

<div class="prefs">
  <nav class="subnav" aria-label="Настройки">
    <h1 class="sectionTitle">Настройки</h1>
    <div class="settingsSearch">
      <Icon name="search" />
      <Input type="search" label="Поиск настроек" placeholder="Поиск настроек" {value}
        onkeydown={event => {
          if (event.key !== 'Escape' || !value || event.isComposing) return
          event.preventDefault()
          event.stopPropagation()
          select(active)
        }}
        oninputcapture={event => select(active, event.currentTarget.value)} />
    </div>
    <div class="settingsSections">
      {#each groups as group (group.id)}
        {const selected = $derived(!query && active === group.id)}
        <button type="button" class={{ chosen: selected }} data-pane={group.id}
          aria-controls={'settings-' + group.id} aria-current={selected ? 'page' : undefined}
          onclick={() => { if (!selected || value) select(group.id) }}>
          <Icon name={group.icon} />{group.id === 'developer' ? 'Разработка' : group.title}
        </button>
      {/each}
    </div>
  </nav>

  <div class="panels" bind:this={panels}>
    <p class="settingsEmpty" role="status" hidden={!query || filtered.some(group => group.visible)}>Нет подходящих настроек</p>
    {#each filtered as group (group.id)}
      <div class="settingsPane" id={'settings-' + group.id} hidden={query ? !group.visible : active !== group.id}>
        <div class="paneTitle">
          <h2>{group.title}</h2>
          {#if group.id === 'about' && (active === group.id || query)}<Logo />{/if}
          {#if group.id === 'developer'}
            <Button variant="quiet" onclick={model.action.hide}>Скрыть раздел</Button>
          {/if}
        </div>
        {#if allBuilt || active === group.id || visited.has(group.id)}
          {#each group.blocks as block, i (i)}
            {const matches = $derived(block.matches)}
            {#snippet fields()}
              {#each block.rows as row, j (row.title)}
                <div class="pref" hidden={!matches.rows[j]}>
                  {#if row.icon}<Icon name={row.icon} />{/if}
                  <div class={['prefText', { path: /^[a-z]:/i.test(row.description) }]}>
                    <b>{row.title}</b>
                    {#if row.description}<small>{row.description}</small>{/if}
                  </div>
                  {#if row.controls.length > 1}
                    <div class="settingActions">
                      {#each row.controls as control, k (k)}
                        <Field label={row.title} {control} />
                      {/each}
                    </div>
                  {:else if row.controls[0]}
                    <Field label={row.title} control={row.controls[0]} />
                  {/if}
                </div>
              {/each}
              {#if block.extra === 'theme'}
                <ThemePanel theme={model.theme} />
              {:else if block.extra === 'winter'}
                <div class="winterSample" hidden={!!query}>{#if !query && active === group.id}<Snow />{/if}</div>
              {:else if block.extra === 'hardware'}
                {const machine = $derived(model.hardware())}
                <div class="diagnostics" data-level={machine.data?.tier}><Computer {machine} /></div>
              {/if}
            {/snippet}
            {#if block.details}
              <details id={block.details.id} class="block" hidden={!matches.visible}
                open={query ? matches.visible : expanded.has(block.details.id)}
                ontoggle={event => remember(event.currentTarget)}>
                <summary><Icon name={block.details.icon} />{block.details.title}<Icon name="chevron-down" /></summary>
                {@render fields()}
              </details>
            {:else}
              <div class="block" hidden={!matches.visible}>{@render fields()}</div>
            {/if}
          {/each}
        {/if}
      </div>
    {/each}
  </div>
</div>
