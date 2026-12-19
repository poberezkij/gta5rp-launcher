<script lang="ts">
  let { close, restore }: { close: () => void; restore: () => void } = $props()
</script>

<p>Временно включена стандартная тема без анимаций. Настройки и избранное сохранены.</p>
<p>Если проблема повторяется, проверьте резервную копию. При её отсутствии поищем выпуск в сети.</p>
<button class="installRelease" onclick={close}>Продолжить</button>
<button onclick={restore}>Восстановить предыдущую версию</button>
