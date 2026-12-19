<script lang="ts">
  let { src, title, close }: { src: string; title: string; close: () => void } = $props()
</script>

<button aria-label="Закрыть изображение" onclick={close}>
  <img class="fullCover" {src} alt={title} decoding="async" referrerpolicy="no-referrer" />
</button>

<style>
  button { display:block; width:100%; padding:0; background:transparent }
</style>
