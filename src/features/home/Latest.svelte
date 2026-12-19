<script lang="ts">
  import { Icon } from '../../components/ui'
  import { sidebar } from './sidebar'
</script>

<button id="latest" hidden={!$sidebar?.latest} onclick={() => $sidebar?.latest?.open()}>
  {#if $sidebar?.latest}
    <small>{$sidebar.latest.date}</small>
    <b class="lastPatch">{$sidebar.latest.title}</b>
    <small>{$sidebar.latest.caption}<Icon name="arrow-up-right" /></small>
  {/if}
</button>
