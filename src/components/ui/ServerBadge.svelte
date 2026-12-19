<script lang="ts">
  import { drawBadge } from './badge'
  let { name, icon }: { name: string; icon?: string } = $props()
</script>

<span aria-hidden="true" {@attach node => drawBadge(node, { name, icon })}></span>
