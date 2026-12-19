<script lang="ts">
  import type { Article } from './model'
  import { loadCover } from './media'
  let { article }: { article: Article } = $props()
</script>

<span class="newsThumb">
  <img alt="" decoding="async" referrerpolicy="no-referrer" loading="lazy"
    {@attach image => loadCover(image, article, true)} />
</span>
