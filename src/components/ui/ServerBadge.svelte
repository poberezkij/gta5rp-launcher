<script lang="ts">
  import { drawBadge } from '../../../ui/core/badge.js'
  let { name, icon }: { name: string; icon?: string } = $props()
</script>

<span aria-hidden="true" {@attach node => drawBadge(node, { name, icon })}></span>
