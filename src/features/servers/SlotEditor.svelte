<script lang="ts">
  let { active, max, remaining, save }: {
    active?: number
    max: number
    remaining?: number
    save(value?: number): string | undefined
  } = $props()
  let field: HTMLInputElement
  let message = $state('')
  function submit() {
    message = field.validity.valid ? save(field.valueAsNumber) ?? '' : 'Укажите целое число от 1 до ' + max
    if (message) {
      field.focus()
      field.select()
    }
  }
</script>

<div class="slotEditor">
  <p>Сообщить один раз, когда будет свободно не меньше указанного числа мест. Лаунчер можно свернуть в трей.</p>
  <label>Свободных мест
    <input type="number" bind:this={field} min="1" {max} step="1" required
      aria-describedby="slotError" aria-invalid={!!message} oninput={() => { message = '' }}
      value={active ?? Math.min(max, (remaining ?? 0) + 1)}
      onkeydown={event => { if (event.key === 'Enter') { event.preventDefault(); submit() } }} />
  </label>
  <small id="slotError" role="status">{message}</small>
  <div class="slotActions">
    {#if active}<button onclick={() => save()}>Снять уведомление</button>{/if}
    <button class="slotSave" onclick={submit}>Уведомить</button>
  </div>
</div>
