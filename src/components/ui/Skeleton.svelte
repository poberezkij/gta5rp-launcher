<script lang="ts">
  let { label }: { label: string } = $props()
</script>

<div class="uiSkeleton" role="status">
  <span aria-hidden="true"></span>
  <small>{label}</small>
</div>
