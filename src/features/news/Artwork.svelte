<script lang="ts">
  import type { Article } from './model'
  import { loadArtwork } from './media'
  import { mediaVisible } from './visibility'

  let { article, video, movie = false }: { article: Article; video?: string; movie?: boolean } = $props()
</script>

<img alt="" referrerpolicy="no-referrer" decoding="async"
  {@attach image => $mediaVisible ? loadArtwork(image, article, video, movie) : undefined} />
