<script lang="ts">
  import { drawGlyph } from '../../../ui/core/glyph.js'
  let { name }: { name: string } = $props()
</script>

<i aria-hidden="true" {@attach node => { drawGlyph(node, name) }}></i>
