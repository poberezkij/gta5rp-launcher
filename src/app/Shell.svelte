<script lang="ts">
  import { Modal, Toast } from '../components/ui'

  let toast: Toast
  export function notify(message: string) { toast.show(message) }
</script>

<Modal title="" titleId="title" closeId="dismiss">
  <div id="body"></div>
</Modal>
<Toast bind:this={toast} />
