<script lang="ts">
  import Button from './Button.svelte'
  import Icon from './Icon.svelte'
  let { text, retry, pending, retryId }: { text: string; retry?: () => void; pending?: string; retryId?: string } = $props()
</script>

<div class="uiMessage uiError">
  <Icon name={pending ? 'info' : 'circle-alert'} />
  <small role="status">{pending || text}</small>
  {#if retry}
    <Button id={retryId} aria-disabled={!!pending} onclick={() => { if (!pending) retry?.() }}><Icon name="refresh-cw" />Повторить</Button>
  {/if}
</div>
