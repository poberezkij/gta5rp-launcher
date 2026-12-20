<script lang="ts">
  import { Icon } from '../../components/ui'
  import { launch, actions } from './index'

  const steps = $derived($launch.steps)
</script>

<section id="launchPanel" hidden={!$launch.server} aria-label={'Этапы запуска · ' + $launch.server}>
  <div><strong>Запуск игры</strong><span id="launchTarget">{$launch.server}</span></div>
  <ul id="launchSteps" aria-live="polite" aria-relevant="additions text">
    {#each steps as step (step.name)}
      <li class={step.tone}>
        {#if step.tone === 'done'}<Icon name="check" />{:else}<i aria-hidden="true"></i>{/if}
        <span>{step.name}</span>
        <small>{step.status}</small>
      </li>
    {/each}
  </ul>
  <button id="revealLaunch" hidden={!$launch.reveal}
    title="Вернуть свёрнутые окна и больше не сворачивать их в этом запуске"
    onclick={() => $actions?.reveal()}>Показать окна</button>
</section>
