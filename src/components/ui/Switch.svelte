<script lang="ts">
  let { label, checked, disabled = false, change }: {
    label: string
    checked: boolean
    disabled?: boolean
    change: (checked: boolean) => void
  } = $props()
</script>

<input class="uiSwitch" type="checkbox" role="switch" aria-label={label}
  {checked} {disabled} onchange={event => change(event.currentTarget.checked)} />
