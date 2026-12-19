<script lang="ts">
  import { Icon } from '../../components/ui'
  let { code, message, advice, label, act, journal }: {
    code:string; message:string; advice:string; label:string; act:()=>void; journal:()=>void
  } = $props()
</script>

<small>Диагностика · {code}</small>
<div class="pcAdvice"><Icon name="circle-alert" /><div>{message}</div></div>
<p>{advice}</p>
<button onclick={act}>{label}</button>
<button onclick={journal}>Посмотреть и скопировать отчёт</button>
