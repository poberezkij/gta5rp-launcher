<script lang="ts">
  import type { Article } from './model'
  import { loadArtwork } from './media'

  let { article, video, movie = false }: { article: Article; video?: string; movie?: boolean } = $props()
</script>

<img alt="" referrerpolicy="no-referrer" decoding="async"
  {@attach image => loadArtwork(image, article, video, movie)} />
