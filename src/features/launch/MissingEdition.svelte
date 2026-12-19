<script lang="ts">
  import { Button } from '../../components/ui'
  let { preferred, alternate, server, locate, once, cancel }: {
    preferred: string; alternate: string; server: string
    locate(): void; once(): void; cancel(): void
  } = $props()
</script>

<p>Проверьте подключение диска или укажите папку игры. Для сервера {server} останется выбрана {preferred}.</p>
<Button onclick={locate}>Указать папку</Button>
<Button variant="primary" class="installRelease" onclick={once}>Играть один раз в {alternate}</Button>
<Button onclick={cancel}>Отмена</Button>

<style>
  :global(.editionFallback) {display:grid;gap:var(--space-2);width:100%}
  p {margin:var(--space-1) 0 var(--space-3);line-height:1.55;overflow-wrap:anywhere}
</style>
