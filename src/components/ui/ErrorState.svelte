<script lang="ts">
  import Button from './Button.svelte'
  import Icon from './Icon.svelte'
  let { text, retry }: { text: string; retry?: () => void } = $props()
</script>

<div class="uiMessage uiError">
  <Icon name="circle-alert" />
  <small role="status">{text}</small>
  {#if retry}
    <Button onclick={retry}><Icon name="refresh-cw" />Повторить</Button>
  {/if}
</div>
