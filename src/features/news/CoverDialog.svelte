<script lang="ts">
  import { mediaVisible } from './visibility'
  let { src, title, close }: { src: string; title: string; close: () => void } = $props()
</script>

<button aria-label="Закрыть изображение" onclick={close}>
  <img class="fullCover" src={$mediaVisible ? src : undefined} alt={title} decoding="async" referrerpolicy="no-referrer" />
</button>

<style>
  button { display:block; width:100%; padding:0; background:transparent }
</style>
