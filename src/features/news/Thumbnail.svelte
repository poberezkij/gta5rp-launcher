<script lang="ts">
  import type { Article } from './model'
  import { loadThumbnail } from './thumbnail'
  import { mediaVisible } from './visibility'
  let { article }: { article: Article } = $props()
</script>

<span class="newsThumb">
  <img alt="" decoding="async" referrerpolicy="no-referrer" loading="lazy" fetchpriority="low"
    {@attach image => $mediaVisible ? loadThumbnail(image, article) : undefined} />
</span>
