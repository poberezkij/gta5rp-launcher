<script lang="ts">
  import logo from '../../ui/logo.svg'
  import { launcherName, launcherTitle, projectStatus } from '../../ui/domain/identity.ts'

  let { sidebar = false }: { sidebar?: boolean } = $props()
  let failed = $state(false)
</script>

{#if sidebar}
  <strong title={launcherTitle}>
    <img id="brand" class="launcherLogo" src={logo} alt={launcherTitle} hidden />
    <span id="fallback">{launcherName}</span>
    <small class="compactStatus">{projectStatus}</small>
  </strong>
{:else if !failed}
  <img class="launcherLogo" src={logo} alt="" width="128" height="42" onerror={() => failed = true} />
{/if}
